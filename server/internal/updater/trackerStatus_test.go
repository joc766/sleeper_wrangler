package updater

import (
	"context"
	"database/sql"
	"fmt"
	"io"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/joc766/sleeper/losers/server/internal/hub"
	"github.com/joc766/sleeper/losers/server/internal/sqlc"
)

func trackerDatabase(t *testing.T, settings string) (*sql.DB, *sqlc.Queries) {
	t.Helper()
	db, err := sql.Open("sqlite", ":memory:")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	_, err = db.Exec(`
		CREATE TABLE MasterLeague (MasterLeagueID INTEGER PRIMARY KEY);
		CREATE TABLE League (LeagueID TEXT, Season TEXT, MasterLeagueID INTEGER, JSONData TEXT);
		INSERT INTO MasterLeague VALUES (1),(2);
		INSERT INTO League VALUES ('other','2026',2,'{"settings":{"playoff_week_start":1}}');
	`)
	if err != nil {
		t.Fatal(err)
	}
	_, err = db.Exec(`INSERT INTO League VALUES ('league','2026',1,?)`, settings)
	if err != nil {
		t.Fatal(err)
	}
	return db, sqlc.New(db)
}

func TestTrackerPlayoffBoundary(t *testing.T) {
	for _, tc := range []struct {
		start, week int
		playoff     bool
	}{
		{15, 14, false}, {15, 15, true}, {15, 18, true},
		{0, 18, false}, {16, 15, false},
	} {
		t.Run(fmt.Sprintf("%d/%d", tc.start, tc.week), func(t *testing.T) {
			_, q := trackerDatabase(t, fmt.Sprintf(`{"settings":{"playoff_week_start":%d}}`, tc.start))
			status, err := GetTrackerStatus(t.Context(), q, 1, NFLState{Season: "2026", Week: tc.week})
			if err != nil || status.IsPlayoff != tc.playoff {
				t.Fatalf("status=%+v err=%v", status, err)
			}
		})
	}
}

func TestMissingPlayoffSettingsFailClosed(t *testing.T) {
	_, q := trackerDatabase(t, `{"settings":{}}`)
	if _, err := GetTrackerStatus(t.Context(), q, 1, NFLState{Season: "2026", Week: 15}); err == nil {
		t.Fatal("missing settings must not enable simulations")
	}
}

func TestUpdaterPublishesPlayoffStatusWithoutFetchingSimulationInputs(t *testing.T) {
	db, q := trackerDatabase(t, `{"settings":{"playoff_week_start":15}}`)
	original := http.DefaultTransport
	http.DefaultTransport = injuryTransport(func(r *http.Request) (*http.Response, error) {
		if r.URL.String() != "https://api.sleeper.app/v1/state/nfl" {
			return nil, fmt.Errorf("unexpected simulation input request: %s", r.URL)
		}
		return &http.Response{
			StatusCode: 200,
			Body:       io.NopCloser(strings.NewReader(`{"season":"2026","display_week":15,"season_start_date":"2026-09-09"}`)),
			Header:     make(http.Header),
		}, nil
	})
	defer func() { http.DefaultTransport = original }()
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	updates := make(chan hub.Update, 1)
	done := make(chan struct{})
	go func() {
		RunUpdater(ctx, db, q, updates, time.Hour, 1)
		close(done)
	}()
	select {
	case update := <-updates:
		if !update.IsPlayoff || update.Week != 15 || update.Projections != nil {
			t.Fatalf("unexpected update: %+v", update)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("updater did not skip simulation and publish playoff status")
	}
	cancel()
	<-done
}
