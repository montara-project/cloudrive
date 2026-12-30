package handlers

import (
	"context"
	"database/sql"
	"sync"
)

// providerLocks caps the connections held during provider calls, so their holders can still get another one.
// ponytail: fixed at 8 per process, derive it from DB_MAX_OPEN_CONNS if pools below 16 are needed.
var providerLocks = make(chan struct{}, 8)

// tryProviderLock takes a lock shared by all API replicas, for work that calls a provider.
// It reports false when another holder has the key. unlock may be called more than once.
func tryProviderLock(ctx context.Context, db *sql.DB, key string) (unlock func(), locked bool, err error) {
	select {
	case providerLocks <- struct{}{}:
	case <-ctx.Done():
		return nil, false, ctx.Err()
	}
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		<-providerLocks
		return nil, false, err
	}
	unlock = sync.OnceFunc(func() {
		_ = tx.Rollback()
		<-providerLocks
	})
	err = tx.QueryRowContext(ctx, "SELECT pg_try_advisory_xact_lock(hashtextextended($1,0))", key).Scan(&locked)
	if err != nil || !locked {
		unlock()
		return nil, false, err
	}
	return unlock, true, nil
}
