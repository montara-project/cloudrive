package handlers

import (
	"log/slog"
	"sync"
	"time"
)

// poolUploadCounts tells apart why uploads are slow. It logs one summary for
// each minute with events, without file names.
type poolUploadCounts struct {
	mu                     sync.Mutex
	api, google, failovers int
	since                  time.Time
	schedule               func(time.Duration, func())
}

var poolUploadStats = &poolUploadCounts{schedule: func(d time.Duration, f func()) { time.AfterFunc(d, f) }}

func (s *poolUploadCounts) add(counter *int) {
	s.mu.Lock()
	defer s.mu.Unlock()
	*counter++
	if s.since.IsZero() {
		s.since = time.Now()
		s.schedule(time.Minute, s.flush)
	}
}

func (s *poolUploadCounts) flush() {
	s.mu.Lock()
	defer s.mu.Unlock()
	slog.Info("pool upload limits", "api_rate_limited", s.api, "google_rate_limited", s.google, "failovers", s.failovers,
		"duration_ms", time.Since(s.since).Milliseconds())
	s.api, s.google, s.failovers, s.since = 0, 0, 0, time.Time{}
}

// PoolUploadRateLimited counts an upload request this API itself refused.
func PoolUploadRateLimited() { poolUploadStats.add(&poolUploadStats.api) }

func (u *poolUpload) logFinish() {
	slog.Info("pool upload finished", "upload", u.ID, "state", u.State, "reason", u.Reason, "size", u.Size,
		"failovers", u.Failovers, "duration_ms", u.FinishedAt.Time.Sub(u.CreatedAt).Milliseconds())
}
