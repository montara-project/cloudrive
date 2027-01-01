package handlers

import (
	"context"
	"math"
	"slices"

	"github.com/google/uuid"
)

// Cold storage takes archived files. The Transfer Center supports no other
// provider besides Google.
const (
	coldAccounts          = ` AND p.protocol='s3_compatible'`
	balanceAccountSources = categorySources + ` AND (p.protocol='s3_compatible' OR (true` + poolRoot + `))`
)

func (a poolAccount) cold() bool { return a.Provider.Protocol == "s3_compatible" }

// archiveTargets opens the one destination of an archive rule. google are the
// accounts that balancing may use too, with the same limits.
func (b *balanceHandler) archiveTargets(ctx context.Context, ws uuid.UUID, google []poolAccount, policies []balancePolicy, self string, id uuid.UUID) ([]*balanceTarget, error) {
	if slices.ContainsFunc(google, func(a poolAccount) bool { return a.ID == id }) {
		return b.targets(ctx, ws, google, policies, self, []uuid.UUID{id})
	}
	accounts, err := b.pools.accountsFrom(ctx, ws, categorySources+coldAccounts)
	if err != nil {
		return nil, err
	}
	i := slices.IndexFunc(accounts, func(a poolAccount) bool { return a.ID == id })
	if i < 0 {
		return nil, nil
	}
	room, err := b.link.Room(ctx, ws, id)
	if err != nil {
		return nil, err
	}
	return []*balanceTarget{{account: accounts[i], identity: room.Identity, left: room.space()}}, nil
}

// space treats a provider without a limit, such as S3, as never full.
func (r balanceRoom) space() int64 {
	if !r.Known {
		return math.MaxInt64
	}
	return r.Available
}
