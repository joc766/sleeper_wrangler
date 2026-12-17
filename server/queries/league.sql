-- name: GetLeagueIDBySeason :one
SELECT
  LeagueID
FROM
  League
WHERE
  Season = ?;

-- name: GetLeagueScoringSettings :one
SELECT
  ScoringSettings
FROM
  League
WHERE
  LeagueID = ?;

-- name: GetLeaguePlayoffStart :one
SELECT CAST(l.JSONData ->> '$.settings.playoff_week_start' AS INTEGER) AS playoff_start
FROM MasterLeague ml
JOIN League l ON ml.MasterLeagueID = l.MasterLeagueID
WHERE ml.MasterLeagueID = ? AND l.Season = ?;
