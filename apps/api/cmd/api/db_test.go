package main

import (
	"os"
	"testing"

	"cloudrive/api/internal/config"
)

func TestConnectDBLimits(t *testing.T) {
	dsn := os.Getenv("TEST_DB_DSN")
	if dsn == "" {
		t.Skip("TEST_DB_DSN not set")
	}
	for _, c := range []struct{ extra, path, statement, idle, search string }{
		{"", "", "5min", "2min", `"$user", public`},
		{"&statement_timeout=7s", "authula", "7s", "2min", "authula"},
	} {
		db, err := connectDB(&config.ConfigDB{DSN: dsn + c.extra, MaxOpenConns: 1}, c.path)
		if err != nil {
			t.Fatal(err)
		}
		defer db.Close()
		var statement, idle, search string
		if err := db.QueryRow(`SELECT current_setting('statement_timeout'),current_setting('idle_in_transaction_session_timeout'),current_setting('search_path')`).Scan(&statement, &idle, &search); err != nil {
			t.Fatal(err)
		}
		if statement != c.statement || idle != c.idle || search != c.search {
			t.Errorf("%q: got %s, %s, %s", c.extra, statement, idle, search)
		}
	}
}
