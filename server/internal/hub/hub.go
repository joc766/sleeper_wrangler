package hub

import "context"

type UserName = string

type Update struct {
	Projections        map[UserName]float64            `json:"projections"`
	Avatars            map[UserName]string             `json:"avatars"`
	TeamNames          map[UserName]string             `json:"team_names"`
	CurrentScores      map[UserName]float64            `json:"current_scores"`
	WeeklyProjections  map[UserName]float64            `json:"weekly_projections"`
	ActiveStarters     map[UserName]map[string]float64 `json:"active_starters"`
	InjuredStarters    map[UserName]map[string]string  `json:"injured_starters"`
	YetToPlay          map[UserName]int                `json:"yet_to_play"`
	YetToPlayPositions map[UserName][]string           `json:"yet_to_play_positions"`
	GameCompletion     map[string]float64              `json:"game_completion"`
	CreatedAt          string                          `json:"created_at"`
	Week               int                             `json:"week"`
	Season             string                          `json:"season"`
	IsComplete         bool                            `json:"is_complete"`
	IsPlayoff          bool                            `json:"is_playoff"`
}

type Hub struct {
	Updates     chan Update
	Subscribe   chan chan Update
	Unsubscribe chan chan Update
}

func NewHub() *Hub {
	return &Hub{
		Updates:     make(chan Update),
		Subscribe:   make(chan chan Update),
		Unsubscribe: make(chan chan Update),
	}
}

func (h *Hub) Run(ctx context.Context) {
	subscribers := make(map[chan Update]struct{})

	for {
		select {
		case <-ctx.Done():
			return
		case ch := <-h.Subscribe:
			subscribers[ch] = struct{}{}
		case ch := <-h.Unsubscribe:
			delete(subscribers, ch)
			close(ch)
		case update := <-h.Updates:
			for ch := range subscribers {
				select {
				case ch <- update:
				default:
					// subscriber isn't keeping up
				}
			}
		}
	}

}
