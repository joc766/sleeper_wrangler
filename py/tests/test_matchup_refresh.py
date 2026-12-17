import json
import sqlite3
from pathlib import Path

import pytest

from sleeper_wrangler.loaders import matchups

SCHEMA = Path(__file__).resolve().parents[2] / "sql" / "schema"


def migrate(conn, filename):
    conn.executescript((SCHEMA / filename).read_text().split("-- +goose Down")[0])


@pytest.fixture
def conn():
    conn = sqlite3.connect(":memory:")
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    for filename in [
        "001_create_core_entities.sql",
        "002_create_players.sql",
        "003_create_matchups.sql",
        "015_matchup_timestamps.sql",
    ]:
        migrate(conn, filename)
    conn.execute(
        "INSERT INTO League (LeagueID, Season, Name, JSONData) VALUES (?, ?, ?, ?)",
        (
            "league",
            "2026",
            "Test",
            json.dumps({"settings": {"playoff_week_start": 15}}),
        ),
    )
    for code in range(1, 5):
        conn.execute(
            "INSERT INTO Roster (RosterCode, LeagueID, Season) VALUES (?, ?, ?)",
            (code, "league", "2026"),
        )
        conn.execute(
            "INSERT INTO Player (PlayerID, FullName, Position) VALUES (?, ?, 'QB')",
            (str(code), f"Player {code}"),
        )
    conn.commit()
    yield conn
    conn.close()


def snapshot(codes):
    return [
        {
            "roster_id": code,
            "matchup_id": matchup,
            "points": float(code),
            "starters": [str(code)],
            "players_points": {str(code): float(code)},
        }
        for code, matchup in enumerate(codes, 1)
    ]


def import_snapshot(conn, monkeypatch, data):
    calls = []

    def fetch(*args):
        calls.append(args)
        return data

    monkeypatch.setattr(matchups, "get_matchups", fetch)
    matchups.load_week_matchups(conn, "league", 15)
    assert calls == [("league", 15)]


def assignments(conn):
    return {
        r["RosterCode"]: (r["MatchupRosterID"], r["MatchupCode"])
        for r in conn.execute(
            "SELECT mr.RosterCode, mr.MatchupRosterID, m.MatchupCode "
            "FROM MatchupRoster mr JOIN Matchup m USING (MatchupID)"
        )
    }


def test_commissioner_reassignments_preserve_roster_and_player_ids(conn, monkeypatch):
    import_snapshot(conn, monkeypatch, snapshot([4, 4, 3, 3]))
    before = assignments(conn)
    players = list(
        conn.execute(
            "SELECT MatchupRosterPlayerID, MatchupRosterID, PlayerID FROM MatchupRosterPlayer"
        )
    )
    # Old code 3 disappears; code 4 changes participants; code 5 is new.
    import_snapshot(conn, monkeypatch, snapshot([5, 4, 4, 5]))
    after = assignments(conn)
    assert {r: v[0] for r, v in before.items()} == {r: v[0] for r, v in after.items()}
    assert {r: v[1] for r, v in after.items()} == {1: 5, 2: 4, 3: 4, 4: 5}
    assert (
        list(
            conn.execute(
                "SELECT MatchupRosterPlayerID, MatchupRosterID, PlayerID FROM MatchupRosterPlayer"
            )
        )
        == players
    )
    assert conn.execute("SELECT COUNT(*) FROM Matchup").fetchone()[0] == 3
    assert not list(conn.execute("PRAGMA foreign_key_check"))
    # Repeating a snapshot is safe and cannot resurrect the obsolete code.
    import_snapshot(conn, monkeypatch, snapshot([5, 4, 4, 5]))
    assert assignments(conn) == after


def test_byes_do_not_leave_stale_roster_assignments(conn, monkeypatch):
    import_snapshot(conn, monkeypatch, snapshot([1, 1, 2, 2]))
    import_snapshot(conn, monkeypatch, snapshot([None, None, 2, 2]))
    assert set(assignments(conn)) == {3, 4}
    assert conn.execute("SELECT COUNT(*) FROM Matchup").fetchone()[0] == 2
    assert conn.execute("SELECT COUNT(*) FROM MatchupRosterPlayer").fetchone()[0] == 2
    import_snapshot(conn, monkeypatch, snapshot([3, 3, 2, 2]))
    assert set(assignments(conn)) == {1, 2, 3, 4}


def database_snapshot(conn):
    return {
        table: [tuple(r) for r in conn.execute(f"SELECT * FROM {table}")]
        for table in ["Matchup", "MatchupRoster", "MatchupRosterPlayer"]
    }


def test_player_failure_rolls_back_entire_refresh(conn, monkeypatch):
    import_snapshot(conn, monkeypatch, snapshot([1, 1, 2, 2]))
    before = database_snapshot(conn)
    changed = snapshot([3, 2, 2, 3])
    changed[0]["players_points"] = {"unknown": 1.0}
    monkeypatch.setattr(matchups, "get_matchups", lambda *_: changed)
    with pytest.raises(KeyError):
        matchups.load_week_matchups(conn, "league", 15)
    assert database_snapshot(conn) == before
    assert not conn.in_transaction


def test_refresh_does_not_commit_callers_transaction(conn, monkeypatch):
    import_snapshot(conn, monkeypatch, snapshot([1, 1, 2, 2]))
    before = database_snapshot(conn)
    conn.execute("BEGIN")
    import_snapshot(conn, monkeypatch, snapshot([3, 2, 2, 3]))
    assert conn.in_transaction
    conn.rollback()
    assert database_snapshot(conn) == before


def test_invalid_matchup_pair_rolls_back_matchup_updates(conn, monkeypatch):
    import_snapshot(conn, monkeypatch, snapshot([1, 1, 2, 2]))
    before = database_snapshot(conn)
    monkeypatch.setattr(matchups, "get_matchups", lambda *_: snapshot([3, 2, 2, None]))
    with pytest.raises(ValueError, match="expected two rosters"):
        matchups.load_week_matchups(conn, "league", 15)
    assert database_snapshot(conn) == before


@pytest.mark.parametrize("bad", [[], snapshot([1, 1]), [snapshot([1])[0]] * 4])
def test_invalid_snapshot_does_not_change_database(conn, monkeypatch, bad):
    import_snapshot(conn, monkeypatch, snapshot([1, 1, 2, 2]))
    before = database_snapshot(conn)
    monkeypatch.setattr(matchups, "get_matchups", lambda *_: bad)
    with pytest.raises(ValueError):
        matchups.load_week_matchups(conn, "league", 15)
    assert database_snapshot(conn) == before


@pytest.mark.parametrize(
    "table,id_column",
    [
        ("Matchup", "MatchupID"),
        ("MatchupRoster", "MatchupRosterID"),
    ],
)
def test_timestamps_track_changes_not_identical_polls(
    conn, monkeypatch, table, id_column
):
    initial = snapshot([1, 1, 2, 2])
    import_snapshot(conn, monkeypatch, initial)
    row = conn.execute(f"SELECT * FROM {table} LIMIT 1").fetchone()
    row_id, created = row[id_column], row["CreatedAt"]
    assert created and row["UpdatedAt"] == created
    conn.execute(f"UPDATE {table} SET UpdatedAt='2000-01-01 00:00:00'")
    conn.commit()
    import_snapshot(conn, monkeypatch, initial)
    row = conn.execute(
        f"SELECT * FROM {table} WHERE {id_column}=?", (row_id,)
    ).fetchone()
    assert row["UpdatedAt"] == "2000-01-01 00:00:00"
    changed = snapshot([1, 1, 2, 2])
    changed[0]["points"] = 99.0
    import_snapshot(conn, monkeypatch, changed)
    row = conn.execute(
        f"SELECT * FROM {table} WHERE {id_column}=?", (row_id,)
    ).fetchone()
    assert row["CreatedAt"] == created
    assert row["UpdatedAt"] != "2000-01-01 00:00:00"


def test_timestamp_migration_does_not_invent_historical_dates():
    with sqlite3.connect(":memory:") as conn:
        for filename in [
            "001_create_core_entities.sql",
            "003_create_matchups.sql",
        ]:
            migrate(conn, filename)
        conn.execute(
            "INSERT INTO Matchup (LeagueID, Season, Week, MatchupCode) "
            "VALUES ('league', '2026', 15, 1)"
        )
        migrate(conn, "015_matchup_timestamps.sql")
        assert conn.execute("SELECT CreatedAt, UpdatedAt FROM Matchup").fetchone() == (
            None,
            None,
        )
        conn.execute("UPDATE Matchup SET IsPlayoff=1")
        created, updated = conn.execute(
            "SELECT CreatedAt, UpdatedAt FROM Matchup"
        ).fetchone()
        assert created is None
        assert updated is not None
        down = (
            (SCHEMA / "015_matchup_timestamps.sql")
            .read_text()
            .split("-- +goose Down")[1]
        )
        conn.executescript(down)
        assert "CreatedAt" not in {
            r[1] for r in conn.execute("PRAGMA table_info(Matchup)")
        }
