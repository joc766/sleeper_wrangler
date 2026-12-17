package updater

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"log"
	"os/exec"
	"time"

	"github.com/joc766/sleeper/losers/server/internal/hub"
	"github.com/joc766/sleeper/losers/server/internal/sqlc"
)

func runPythonLoserSimulation(ctx context.Context) (hub.Update, error) {
	cmd := exec.CommandContext(
		ctx,
		"loser-probs",
	)

	var outBuffer, stderr bytes.Buffer
	cmd.Stdout = &outBuffer
	cmd.Stderr = &stderr

	if err := cmd.Run(); err != nil {
		return hub.Update{}, fmt.Errorf("python simulation failed: %w; stderr: %s", err, stderr.String())
	}

	var update hub.Update
	if err := json.Unmarshal(outBuffer.Bytes(), &update); err != nil {
		return hub.Update{}, fmt.Errorf("invalid simulation JSON: %w; stdout: %q", err, outBuffer.String())
	}
	return update, nil
}

func RunUpdater(ctx context.Context, database *sql.DB, queries *sqlc.Queries, updates chan hub.Update, projectionPollInterval time.Duration, masterLeagueID int) {
	nextProjectionCheck := time.Time{}
	poll := time.NewTimer(0)
	defer poll.Stop()
	for {
		select {
		case <-poll.C:
		case <-ctx.Done():
			return
		}
		// Pace failures and intentionally skipped playoff weeks too.
		poll.Reset(time.Minute)
		if ctx.Err() != nil {
			return
		}
		nflState, err := GetNFLState(ctx)
		if err != nil {
			log.Printf("Error checking NFL State: %v", err)
			continue
		}
		status, err := GetTrackerStatus(ctx, queries, masterLeagueID, nflState)
		if err != nil {
			log.Printf("Error checking tracker status: %v", err)
			continue
		}
		if status.IsPlayoff {
			// Publish current availability even though there are no new simulations.
			select {
			case updates <- hub.Update{Season: status.Season, Week: status.Week, IsPlayoff: true}:
			case <-ctx.Done():
				return
			}
			continue
		}
		gameStatusChanged, err := CheckNewGameStatus(ctx, queries, nflState.SeasonStartDate, nflState.Week)
		if err != nil {
			log.Printf("Error checking game status: %v", err)
		}

		matchupsChanged, err := CheckNewMatchups(ctx, queries, nflState.Season, nflState.Week)
		if err != nil {
			log.Printf("Error checking new matchups: %v", err)
		}
		// Keep the undocumented projections endpoint on a separate polling schedule.
		projectionsChanged := false
		if !time.Now().Before(nextProjectionCheck) {
			projectionsChanged, err = CheckNewProjections(ctx, database, queries, nflState.Season, nflState.Week)
			if err != nil {
				log.Printf("Error checking projections: %v", err)
			} else {
				nextProjectionCheck = time.Now().Add(projectionPollInterval)
			}
		}
		if gameStatusChanged || matchupsChanged || projectionsChanged {
			log.Printf("gameStatusChanged: %v, matchupsChanged: %v, projectionsChanged: %v", gameStatusChanged, matchupsChanged, projectionsChanged)
			if update, err := runPythonLoserSimulation(ctx); err != nil {
				log.Printf("Error during simulation: %v", err)
			} else {
				select {
				case updates <- update:
				case <-ctx.Done():
					return
				}
			}
		}
	}
}
