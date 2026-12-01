import json
import sqlite3

import pytest

from sleeper_wrangler.db.league import select_league_json_settings
from sleeper_wrangler.db.matchup import InsertMatchupParms, insert_matchups
from sleeper_wrangler.loaders import matchups


@pytest.fixture
def conn():
    with sqlite3.connect(":memory:") as connection:
        connection.row_factory = sqlite3.Row
        connection.execute(
            "CREATE TABLE League (LeagueID TEXT, Season TEXT, Settings TEXT, JSONData TEXT)"
        )
        yield connection


@pytest.mark.parametrize(
    "playoff_start, week, expected_flag, expected_round",
    [
        (14, 13, 0, None),
        (14, 14, 1, 1),
        (14, 16, 1, 3),
        (16, 15, 0, None),
        (16, 16, 1, 1),
        (15, 15, 1, 1),
        (0, 17, 0, None),
    ],
)
def test_matchup_playoffs_use_jsondata(
    conn, monkeypatch, playoff_start, week, expected_flag, expected_round
):
    settings = {"playoff_week_start": playoff_start}
    conn.execute(
        "INSERT INTO League VALUES (?, ?, ?, ?)",
        (
            "league",
            "2026",
            json.dumps({"playoff_week_start": 15}),
            json.dumps({"settings": settings}),
        ),
    )
    assert select_league_json_settings(conn, "league") == settings

    monkeypatch.setattr(
        matchups, "get_matchups", lambda *_: [{"matchup_id": 1}, {"matchup_id": 1}]
    )
    inserted = []
    monkeypatch.setattr(
        matchups, "insert_matchups", lambda _, rows: inserted.extend(rows)
    )

    matchups.load_matchups(conn, "league", week)

    assert len(inserted) == 1
    assert inserted[0].IsPlayoff == expected_flag
    assert inserted[0].PlayoffRound == expected_round


def test_reload_updates_playoff_metadata(conn):
    conn.execute(
        """
        CREATE TABLE Matchup (
            LeagueID TEXT, Season TEXT, Week INTEGER, MatchupCode INTEGER,
            PlayoffRound INTEGER, IsPlayoff INTEGER, JSONData TEXT,
            UNIQUE (LeagueID, Season, Week, MatchupCode)
        )
        """
    )
    original = InsertMatchupParms(
        LeagueID="league",
        Season="2026",
        Week=14,
        MatchupCode=1,
        PlayoffRound=None,
        IsPlayoff=0,
    )
    insert_matchups(conn, [original])
    insert_matchups(conn, [original._replace(IsPlayoff=1, PlayoffRound=1)])

    rows = conn.execute("SELECT IsPlayoff, PlayoffRound FROM Matchup").fetchall()
    assert [tuple(row) for row in rows] == [(1, 1)]
