-- +goose Up
-- Historical creation/update times are unknown; leave existing rows NULL.
ALTER TABLE Matchup ADD COLUMN CreatedAt TEXT;
ALTER TABLE Matchup ADD COLUMN UpdatedAt TEXT;
ALTER TABLE MatchupRoster ADD COLUMN CreatedAt TEXT;
ALTER TABLE MatchupRoster ADD COLUMN UpdatedAt TEXT;

-- +goose StatementBegin
CREATE TRIGGER matchup_created_at AFTER INSERT ON Matchup
BEGIN
  UPDATE Matchup SET CreatedAt = CURRENT_TIMESTAMP, UpdatedAt = CURRENT_TIMESTAMP
  WHERE MatchupID = NEW.MatchupID;
END;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE TRIGGER matchup_updated_at
AFTER UPDATE OF LeagueID, Season, Week, MatchupCode, PlayoffRound, IsPlayoff, JSONData ON Matchup
WHEN OLD.LeagueID IS NOT NEW.LeagueID OR OLD.Season IS NOT NEW.Season
  OR OLD.Week IS NOT NEW.Week OR OLD.MatchupCode IS NOT NEW.MatchupCode
  OR OLD.PlayoffRound IS NOT NEW.PlayoffRound OR OLD.IsPlayoff IS NOT NEW.IsPlayoff
  OR OLD.JSONData IS NOT NEW.JSONData
BEGIN
  UPDATE Matchup SET UpdatedAt = CURRENT_TIMESTAMP WHERE MatchupID = NEW.MatchupID;
END;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE TRIGGER matchup_roster_created_at AFTER INSERT ON MatchupRoster
BEGIN
  UPDATE MatchupRoster SET CreatedAt = CURRENT_TIMESTAMP, UpdatedAt = CURRENT_TIMESTAMP
  WHERE MatchupRosterID = NEW.MatchupRosterID;
END;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE TRIGGER matchup_roster_updated_at
AFTER UPDATE OF MatchupID, RosterID, RosterCode, LeagueID, Season, Week,
  Points, ProjectedPoints, IsWinner, JSONData ON MatchupRoster
WHEN OLD.MatchupID IS NOT NEW.MatchupID OR OLD.RosterID IS NOT NEW.RosterID
  OR OLD.RosterCode IS NOT NEW.RosterCode OR OLD.LeagueID IS NOT NEW.LeagueID
  OR OLD.Season IS NOT NEW.Season OR OLD.Week IS NOT NEW.Week
  OR OLD.Points IS NOT NEW.Points OR OLD.ProjectedPoints IS NOT NEW.ProjectedPoints
  OR OLD.IsWinner IS NOT NEW.IsWinner OR OLD.JSONData IS NOT NEW.JSONData
BEGIN
  UPDATE MatchupRoster SET UpdatedAt = CURRENT_TIMESTAMP
  WHERE MatchupRosterID = NEW.MatchupRosterID;
END;
-- +goose StatementEnd

-- +goose Down
DROP TRIGGER matchup_roster_updated_at;
DROP TRIGGER matchup_roster_created_at;
DROP TRIGGER matchup_updated_at;
DROP TRIGGER matchup_created_at;
ALTER TABLE MatchupRoster DROP COLUMN UpdatedAt;
ALTER TABLE MatchupRoster DROP COLUMN CreatedAt;
ALTER TABLE Matchup DROP COLUMN UpdatedAt;
ALTER TABLE Matchup DROP COLUMN CreatedAt;
