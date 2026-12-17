package updater

import (
	"context"
	"fmt"

	"github.com/joc766/sleeper/losers/server/internal/sqlc"
)

type TrackerStatus struct {
	Season    string
	Week      int
	IsPlayoff bool
}

// Use the current Sleeper week, never the week of the last saved simulation.
func GetTrackerStatus(ctx context.Context, queries *sqlc.Queries, masterLeagueID int, state NFLState) (TrackerStatus, error) {
	if state.Season == "" || state.Week < 1 {
		return TrackerStatus{}, fmt.Errorf("invalid current NFL season or week")
	}
	start, err := queries.GetLeaguePlayoffStart(ctx, sqlc.GetLeaguePlayoffStartParams{
		Masterleagueid: int64(masterLeagueID),
		Season:         state.Season,
	})
	if err != nil {
		return TrackerStatus{}, err
	}
	if start < 0 {
		return TrackerStatus{}, fmt.Errorf("invalid league playoff start week")
	}
	return TrackerStatus{
		Season: state.Season, Week: state.Week,
		IsPlayoff: start > 0 && int64(state.Week) >= start,
	}, nil
}
