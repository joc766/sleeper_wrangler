import json
import sqlite3
from collections import defaultdict

from sleeper_wrangler.db.league import select_league_json_settings, select_league_season
from sleeper_wrangler.db.matchup import (
    InsertMatchupParms,
    InsertMatchupRosterParms,
    insert_matchup_rosters,
    insert_matchups,
    select_matchups,
)
from sleeper_wrangler.db.roster import select_rosters
from sleeper_wrangler.db.transaction import transaction
from sleeper_wrangler.loaders.matchup_players import load_matchup_players
from sleeper_wrangler.sleeper_api import get_matchups


def load_matchups(
    conn: sqlite3.Connection,
    league_id: str,
    week: int,
    matchup_data: list[dict] | None = None,
):
    season: str = select_league_season(conn, league_id)
    settings = select_league_json_settings(conn, league_id)
    playoff_start_week = settings["playoff_week_start"]
    is_playoff = playoff_start_week > 0 and week >= playoff_start_week
    matchups = get_matchups(league_id, week) if matchup_data is None else matchup_data

    # Group matchups by matchup_id to create unique Matchup records
    matchups_by_code = defaultdict(list)
    for m in matchups:
        if m.get("matchup_id") is not None:
            matchups_by_code[m["matchup_id"]].append(m)

    matchup_rows: list[InsertMatchupParms] = [
        InsertMatchupParms(
            LeagueID=league_id,
            Season=season,
            Week=week,
            MatchupCode=matchup_id,
            IsPlayoff=int(is_playoff),
            PlayoffRound=week - playoff_start_week + 1 if is_playoff else None,
            JSONData=json.dumps(matchup_rosters),
        )
        for matchup_id, matchup_rosters in matchups_by_code.items()
    ]
    insert_matchups(conn, matchup_rows)
    return matchups


def load_matchup_rosters(
    conn: sqlite3.Connection,
    league_id: str,
    week: int,
    matchup_data: list[dict] | None = None,
):
    rosters_by_code = {
        r.RosterCode: r.RosterID for r in select_rosters(conn, league_id)
    }
    matchup_roster_data = []

    # Stored matchup JSON may describe a code no longer present in Sleeper.
    # Use it only to resolve IDs, never as the source of roster assignments.
    matchups_by_code = {
        m.MatchupCode: m for m in select_matchups(conn, league_id, week)
    }
    current = get_matchups(league_id, week) if matchup_data is None else matchup_data
    rosters_by_matchup = defaultdict(list)
    for roster in current:
        if roster.get("matchup_id") is not None:
            rosters_by_matchup[roster["matchup_id"]].append(roster)
    for code, rosters in rosters_by_matchup.items():
        m = matchups_by_code[code]
        if len(rosters) != 2:
            raise ValueError(f"expected two rosters for matchup {code}")
        matchup_roster_data.extend(
            InsertMatchupRosterParms(
                MatchupID=m.MatchupID,
                RosterCode=r["roster_id"],
                RosterID=rosters_by_code.get(r["roster_id"]),
                LeagueID=league_id,
                Season=m.Season,
                Week=m.Week,
                Points=r["points"],
                IsWinner=int(r["points"] > rosters[i ^ 1]["points"]),
                JSONData=json.dumps(r),
            )
            for i, r in enumerate(rosters)
        )
    insert_matchup_rosters(conn, matchup_roster_data)


def load_week_matchups(conn: sqlite3.Connection, league_id: str, week: int):
    """Import a single fresh snapshot without partially committing assignments."""
    current = get_matchups(league_id, week)
    if not current:
        raise ValueError("no matchups returned by Sleeper")
    roster_codes = [r["roster_id"] for r in current]
    if len(set(roster_codes)) != len(roster_codes):
        raise ValueError("duplicate roster IDs returned by Sleeper")
    expected = {r.RosterCode for r in select_rosters(conn, league_id)}
    if set(roster_codes) != expected:
        raise ValueError("Sleeper matchup snapshot does not match league rosters")
    with transaction(conn):
        load_matchups(conn, league_id, week, current)
        load_matchup_rosters(conn, league_id, week, current)
        # A roster moved to a bye must not retain an old active assignment.
        active = {r["roster_id"] for r in current if r.get("matchup_id") is not None}
        stale_ids = [
            row["MatchupRosterID"]
            for row in conn.execute(
                "SELECT MatchupRosterID, RosterCode FROM MatchupRoster "
                "WHERE LeagueID = ? AND Week = ?",
                (league_id, week),
            )
            if row["RosterCode"] not in active
        ]
        for roster_id in stale_ids:
            conn.execute(
                "DELETE FROM MatchupRosterPlayer WHERE MatchupRosterID = ?",
                (roster_id,),
            )
            conn.execute(
                "DELETE FROM MatchupRoster WHERE MatchupRosterID = ?", (roster_id,)
            )
        load_matchup_players(conn, league_id, week)
