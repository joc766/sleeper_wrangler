package main

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/joc766/sleeper/losers/server/internal/hub"
	"github.com/joc766/sleeper/losers/server/internal/sqlc"
	"github.com/joc766/sleeper/losers/server/internal/updater"
)

func TestEventAvatarSource(t *testing.T) {
	db, err := sql.Open("sqlite", ":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	_, err = db.Exec(`
		CREATE TABLE User (UserID TEXT, UserName TEXT);
		CREATE TABLE League (LeagueID TEXT, Season TEXT, MasterLeagueID INTEGER);
		CREATE TABLE Roster (LeagueID TEXT, UserID TEXT, TeamAvatar TEXT);
		INSERT INTO User VALUES ('1','alice'), ('2','bob');
		INSERT INTO League VALUES ('old','2025',1), ('latest','2026',1), ('other','2027',2);
		INSERT INTO Roster VALUES ('latest','1','team-logo'), ('latest','2',NULL),
			('old','2','old-logo'), ('other','2','other-logo');`)
	if err != nil {
		t.Fatal(err)
	}
	update := hub.Update{
		Projections: map[string]float64{"alice": 0, "bob": 1},
		Avatars:     map[string]string{"alice": "profile-a", "bob": "profile-b"},
	}
	for _, tc := range []struct{ source, alice string }{{"roster", "team-logo"}, {"user", "profile-a"}} {
		cfg := AppConfig{Database: db, MasterLeagueID: 1, AvatarSource: tc.source}
		var event bytes.Buffer
		if err := cfg.writeEvent(context.Background(), &event, update); err != nil {
			t.Fatal(err)
		}
		var got hub.Update
		if err := json.Unmarshal(bytes.TrimPrefix(event.Bytes(), []byte("data: ")), &got); err != nil {
			t.Fatal(err)
		}
		if got.Avatars["alice"] != tc.alice || got.Avatars["bob"] != "profile-b" {
			t.Errorf("%s avatars: %v", tc.source, got.Avatars)
		}
	}
}

type flushRecorder struct {
	*httptest.ResponseRecorder
	flushed chan struct{}
}

func (w *flushRecorder) Flush() {
	w.ResponseRecorder.Flush()
	select {
	case w.flushed <- struct{}{}:
	default:
	}
}

func TestEventsCancellation(t *testing.T) {
	for _, shutdown := range []bool{false, true} {
		name := "client disconnect"
		if shutdown {
			name = "application shutdown"
		}
		t.Run(name, func(t *testing.T) {
			database, err := sql.Open("sqlite", ":memory:")
			if err != nil {
				t.Fatal(err)
			}
			defer database.Close()
			if _, err := database.Exec("CREATE TABLE LoserProjections (LoserProjectionID INTEGER PRIMARY KEY, ProjectionData TEXT, CreatedAt TEXT, Gamestatus TEXT, Week INTEGER, Season TEXT)"); err != nil {
				t.Fatal(err)
			}
			createTrackerLeague(t, database)
			queries := sqlc.New(database)
			cfg := AppConfig{Queries: queries, MasterLeagueID: 1, FetchNFLState: fakeNFLState(14)}
			ctx, cancel := context.WithCancel(context.Background())
			defer cancel()
			h := hub.NewHub()
			go h.Run(ctx)
			requestCtx, disconnect := context.WithCancel(context.Background())
			defer disconnect()
			r := httptest.NewRequest("GET", "/events", nil).WithContext(requestCtx)
			w := &flushRecorder{httptest.NewRecorder(), make(chan struct{}, 1)}
			done := make(chan struct{})
			go func() {
				cfg.handleEvents(ctx, h)(w, r)
				close(done)
			}()
			select {
			case <-w.flushed:
			case <-time.After(2 * time.Second):
				t.Fatal("SSE connection did not open with an empty projections table")
			}
			if shutdown {
				cancel()
			} else {
				disconnect()
			}
			select {
			case <-done:
			case <-time.After(2 * time.Second):
				t.Fatal("SSE handler did not exit after cancellation")
			}
		})
	}
}

func fakeNFLState(week int) func(context.Context) (updater.NFLState, error) {
	return func(context.Context) (updater.NFLState, error) {
		return updater.NFLState{Season: "2026", Week: week}, nil
	}
}

func createTrackerLeague(t *testing.T, database *sql.DB) {
	t.Helper()
	_, err := database.Exec(`
		CREATE TABLE MasterLeague (MasterLeagueID INTEGER PRIMARY KEY);
		CREATE TABLE League (LeagueID TEXT, Season TEXT, MasterLeagueID INTEGER, JSONData TEXT);
		INSERT INTO MasterLeague VALUES (1);
		INSERT INTO League VALUES ('league','2026',1,'{"settings":{"playoff_week_start":15}}');
	`)
	if err != nil {
		t.Fatal(err)
	}
}

func TestPlayoffEventsWithoutSavedProjections(t *testing.T) {
	database, err := sql.Open("sqlite", ":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer database.Close()
	createTrackerLeague(t, database)
	// Deliberately no LoserProjections or Roster table: neither is needed.
	cfg := AppConfig{
		Database: database, Queries: sqlc.New(database), MasterLeagueID: 1,
		AvatarSource: "roster", FetchNFLState: fakeNFLState(15),
	}
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	h := hub.NewHub()
	go h.Run(ctx)
	w := &flushRecorder{httptest.NewRecorder(), make(chan struct{}, 1)}
	done := make(chan struct{})
	go func() {
		cfg.handleEvents(ctx, h)(w, httptest.NewRequest("GET", "/events", nil))
		close(done)
	}()
	select {
	case <-w.flushed:
	case <-time.After(2 * time.Second):
		t.Fatal("playoff status did not arrive")
	}
	cancel()
	<-done
	if w.Code != 200 {
		t.Fatalf("status=%d: %s", w.Code, w.Body.String())
	}
	var update hub.Update
	if err := json.Unmarshal(bytes.TrimPrefix(w.Body.Bytes(), []byte("data: ")), &update); err != nil {
		t.Fatal(err)
	}
	if !update.IsPlayoff || update.Week != 15 || update.Season != "2026" || update.Projections != nil {
		t.Fatalf("unexpected playoff event: %+v", update)
	}
}

func TestPlayoffCountsDoNotRequireSavedProjections(t *testing.T) {
	database, err := sql.Open("sqlite", ":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer database.Close()
	createTrackerLeague(t, database)
	_, err = database.Exec(`
		CREATE TABLE User (UserID TEXT, UserName TEXT);
		CREATE TABLE Roster (RosterID INTEGER, UserID TEXT);
		CREATE TABLE Matchup (MatchupID INTEGER, LeagueID TEXT, Season TEXT, Week INTEGER, IsPlayoff INTEGER);
		CREATE TABLE MatchupRoster (MatchupRosterID INTEGER, MatchupID INTEGER, RosterID INTEGER, Season TEXT, Week INTEGER, Points REAL);
		INSERT INTO User VALUES ('alice','alice');
		INSERT INTO Roster VALUES (1,'alice');
		INSERT INTO Matchup VALUES (1,'league','2026',14,0),(2,'league','2026',15,1);
		INSERT INTO MatchupRoster VALUES (1,1,1,'2026',14,10),(2,2,1,'2026',15,0);
	`)
	if err != nil {
		t.Fatal(err)
	}
	cfg := AppConfig{
		Queries: sqlc.New(database), MasterLeagueID: 1, TrackStartSeason: "2026",
		TrackStartWeek: 1, FetchNFLState: fakeNFLState(15),
	}
	w := httptest.NewRecorder()
	cfg.handleGetLoserData(t.Context())(w, httptest.NewRequest("GET", "/loserCounts", nil))
	if w.Code != 200 {
		t.Fatalf("status=%d: %s", w.Code, w.Body.String())
	}
	var records []struct{ Week int }
	if err := json.Unmarshal(w.Body.Bytes(), &records); err != nil {
		t.Fatal(err)
	}
	if len(records) != 1 || records[0].Week != 14 {
		t.Fatalf("unexpected records: %s", w.Body.String())
	}
}
