import json
import sqlite3
from datetime import date
from types import SimpleNamespace

import pytest

from sleeper_wrangler.losers import __main__ as cli


@pytest.mark.parametrize("week", [15, 16, 18])
def test_cli_refuses_playoff_calculations(monkeypatch, week):
    conn = sqlite3.connect(":memory:")
    conn.row_factory = sqlite3.Row
    conn.execute("CREATE TABLE League (LeagueID TEXT, Season TEXT, JSONData TEXT)")
    conn.execute(
        "INSERT INTO League VALUES ('league','2026',?)",
        (json.dumps({"settings": {"playoff_week_start": 15}}),),
    )
    monkeypatch.setattr(cli, "sleeper_connect", lambda: conn)
    monkeypatch.setattr(
        cli,
        "get_nfl_state",
        lambda: SimpleNamespace(
            season="2026",
            week=week,
            season_start_date=date(2026, 9, 9),
        ),
    )

    def unexpected(*_args, **_kwargs):
        pytest.fail("playoff calculations must stop before importing or simulating")

    monkeypatch.setattr(cli, "load_week_matchups", unexpected)
    monkeypatch.setattr(cli, "calc_loser_data", unexpected)
    with pytest.raises(SystemExit, match="disabled during league playoffs"):
        cli.main()


@pytest.mark.parametrize("start,week", [(15, 14), (0, 18)])
def test_cli_still_imports_eligible_weeks(monkeypatch, start, week):
    with sqlite3.connect(":memory:") as conn:
        conn.row_factory = sqlite3.Row
        conn.execute("CREATE TABLE League (LeagueID TEXT, Season TEXT, JSONData TEXT)")
        conn.execute(
            "INSERT INTO League VALUES ('league','2026',?)",
            (json.dumps({"settings": {"playoff_week_start": start}}),),
        )
        monkeypatch.setattr(cli, "sleeper_connect", lambda: conn)
        monkeypatch.setattr(
            cli,
            "get_nfl_state",
            lambda: SimpleNamespace(
                season="2026", week=week, season_start_date=date(2026, 9, 9)
            ),
        )

        def reached_import(*_args):
            raise RuntimeError("reached eligible import")

        monkeypatch.setattr(cli, "load_week_matchups", reached_import)
        with pytest.raises(RuntimeError, match="reached eligible import"):
            cli.main()
