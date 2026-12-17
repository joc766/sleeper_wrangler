# Sleeper Wrangler

Pull fantasy football league data from the Sleeper API into SQLite.
The loader lives in `src/sleeper_wrangler/get_data.py`.

### Tracker avatars

The server defaults to `AVATAR_SOURCE=roster`: `/events` uses custom team
logos from the latest season of `MASTER_LEAGUE_ID`, with profile avatars
for managers without a team logo. Apply migration 014 (`goose up`) and run
the league data loader to populate the logos. Later syncs also pick up
changed or removed logos.

Set `AVATAR_SOURCE=user` in the server environment and restart the server
to use profile avatars instead. Switching modes does not require another
sync or projection run.

### Matchup refreshes and timestamps

Both the league loader and live simulations import each week from one fresh
Sleeper response in a single transaction. Commissioner edits move existing
roster rows to their new matchup without changing their IDs or player references.
Old matchup records are retained, but their stored JSON is not replayed as
current assignments. Rosters moved to a bye have their old weekly participation
and player rows removed, matching the existing behavior of excluding byes.
Incomplete or duplicate-roster responses are rejected without changing the week.

Migration 015 adds UTC `CreatedAt` and `UpdatedAt` timestamps to `Matchup` and
`MatchupRoster`. Database triggers stamp new rows and advance `UpdatedAt` only
when stored data changes, not on identical polling updates. Existing timestamps
remain NULL because their original dates are unknown; subsequent changes set
`UpdatedAt` without inventing a creation date. These fields describe local
database activity, not when a commissioner made an edit in Sleeper.

Apply the migration with `goose up` before deploying.

### Playoff cutoff

Loser simulations stop when Sleeper's current `display_week` reaches the league's
`settings.playoff_week_start` (a value of 0 means no playoffs). Both the server
updater and the `loser-probs` CLI enforce this. The general league loader can
still import playoff matchups.

During playoff weeks, `/events` sends current-season/week status with
`is_playoff: true` instead of replaying a saved regular-season loser. The UI
shows only the historical chart and hides the entire tab selector. Live status
checks continue so an already-open page can switch when playoffs start.
`/loserCounts` uses the current week during playoffs and does not require a
saved simulation. Existing historical playoff-count configuration is unchanged.

## Database migrations

The schema is managed by [Goose](https://github.com/pressly/goose) SQL migrations
in `sql/schema/`. Install the Goose CLI on macOS with:

```sh
brew install goose
```

From the repository root, configure Goose to use the same database as the loader
(the loader currently sets `db_path` in `get_data.py`; adjust both paths together):

```sh
export GOOSE_DRIVER=sqlite3
export GOOSE_DBSTRING="$HOME/.local/share/sleeper/db.sqlite3"
export GOOSE_MIGRATION_DIR=./sql/schema
mkdir -p "$(dirname "$GOOSE_DBSTRING")"
```

For a **new, empty database**, apply the migrations before running the loader:

```sh
goose up
goose status
```

Goose records applied versions in `goose_db_version`, so subsequent `goose up`
runs apply only pending migrations. Each migration runs in a transaction.

### Migration layout

| Version | Contents |
| --- | --- |
| `00001_create_core_entities.sql` | User, League, Team, and their indexes |
| `00002_create_players.sql` | Player, its indexes, and the full-name trigger |
| `00003_create_matchups.sql` | Matchup, MatchupRoster, MatchupRosterPlayer, and their indexes |
| `00004_create_statistics.sql` | WeeklyStats, SeasonStats, their indexes, and the timestamp trigger |
| `00005_create_drafts.sql` | Draft, DraftPick, and their indexes |

Dependencies are created first and dropped last. Every file has `-- +goose Up`
and `-- +goose Down` sections. Triggers use `-- +goose StatementBegin` and
`-- +goose StatementEnd` so Goose treats their internal semicolons as part of
one statement. Dropping a table also drops its indexes.

The original illustrative queries are kept separately in `sql/examples.sql`.

### Existing databases

These five migrations reproduce the former `schema.sql`; they initialize a
database rather than upgrade a different legacy schema. A normal `goose up`
against an unversioned database with existing tables will fail with
"table already exists".

- If the data can be reloaded, point Goose and the loader at a new database,
  run `goose up`, and reload from Sleeper.
- To keep an existing database, back it up and compare its tables, columns,
  constraints, indexes, and triggers against a fresh database created by these
  migrations. **Only if the schemas match and no migrations have been recorded**,
  initialize Goose's tracking table and record these five versions as applied:

  ```sh
  goose status
  sqlite3 "$GOOSE_DBSTRING" <<'SQL'
  BEGIN;
  INSERT INTO goose_db_version (version_id, is_applied)
  VALUES (1, 1), (2, 1), (3, 1), (4, 1), (5, 1);
  COMMIT;
  SQL
  goose status
  ```

  If the schema differs (including databases built from `sql/old/`), reconcile
  those differences before baselining; recording a version does not change the
  actual schema.

### Future changes and rollbacks

Create a new numbered migration rather than editing an already-applied file:

```sh
goose -s create add_player_birth_date sql
```

Fill in its `Up` and `Down` sections, then run `goose up`. To roll back the most
recent migration, use `goose down`; `goose down-to 0` rolls back everything.
The initial migrations' rollbacks drop tables and their data, so use these
commands only when that data loss is intended.
