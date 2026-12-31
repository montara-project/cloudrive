package handlers

import (
	"bytes"
	"log/slog"
	"strings"
	"testing"
	"time"
)

func TestPoolUploadStatsSummary(t *testing.T) {
	var out bytes.Buffer
	old := slog.Default()
	slog.SetDefault(slog.New(slog.NewTextHandler(&out, nil)))
	defer slog.SetDefault(old)
	var flush []func()
	s := &poolUploadCounts{schedule: func(_ time.Duration, f func()) { flush = append(flush, f) }}
	s.add(&s.api)
	s.add(&s.api)
	s.add(&s.google)
	s.add(&s.failovers)
	if len(flush) != 1 {
		t.Fatalf("%d summaries scheduled for one minute", len(flush))
	}
	flush[0]()
	if !strings.Contains(out.String(), "api_rate_limited=2 google_rate_limited=1 failovers=1") {
		t.Fatal(out.String())
	}
	s.add(&s.google)
	if len(flush) != 2 || s.api != 0 || s.google != 1 {
		t.Fatal("the next minute must start from zero", len(flush), s.api, s.google)
	}
}
