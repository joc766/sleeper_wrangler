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
from sleeper_wrangler.sleeper_api import get_matchups


def load_matchups(conn: sqlite3.Connection, league_id: str, week: int):
    season: str = select_league_season(conn, league_id)
    settings = select_league_json_settings(conn, league_id)
    playoff_start_week = settings["playoff_week_start"]
    is_playoff = playoff_start_week > 0 and week >= playoff_start_week
    matchups: list[dict] = get_matchups(league_id, week)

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


def load_matchup_rosters(conn: sqlite3.Connection, league_id: str, week: int):
    rosters_by_code = {
        r.RosterCode: r.RosterID for r in select_rosters(conn, league_id)
    }
    matchup_roster_data = []

    for m in select_matchups(conn, league_id, week):
        rosters: list = json.loads(m.JSONData)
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
