package handlers

import (
	"context"
	"database/sql"
	"encoding/json"
	"regexp"
	"slices"
	"strings"

	"cloudrive/api/internal/lib/apperr"
	"github.com/google/uuid"
)

// An extension such as "mp4", a MIME type, or a MIME group such as "video/*".
var fileTypePattern = regexp.MustCompile(`^([a-z0-9][a-z0-9.+-]{0,31}|[a-z]+/(\*|[a-z0-9][a-z0-9.+-]{0,99}))$`)

func cleanFileTypes(types []string) ([]string, bool) {
	out := []string{}
	for _, t := range types {
		t = strings.TrimPrefix(strings.ToLower(strings.TrimSpace(t)), ".")
		if !fileTypePattern.MatchString(t) {
			return nil, false
		}
		if !slices.Contains(out, t) {
			out = append(out, t)
		}
	}
	return out, len(out) <= 50
}

func fileTypeMatches(types []string, name, mime string) bool {
	name, mime = strings.ToLower(name), strings.ToLower(mime)
	return slices.ContainsFunc(types, func(t string) bool {
		if group, ok := strings.CutSuffix(t, "*"); ok {
			return strings.HasPrefix(mime, group)
		}
		if strings.Contains(t, "/") {
			return mime == t
		}
		return strings.HasSuffix(name, "."+t)
	})
}

// poolRouting names the accounts an upload tries before the one with the most
// free space. Accounts that left the pool are ignored.
type poolRouting struct {
	Strategy string      `json:"strategy"`
	Accounts []uuid.UUID `json:"account_ids"`
	MinSize  int64       `json:"min_size_bytes"`
	Types    []string    `json:"file_types"`
}

// clean drops the fields that the strategy does not use.
func (r poolRouting) clean() (poolRouting, error) {
	out := poolRouting{Strategy: r.Strategy, Accounts: []uuid.UUID{}, Types: []string{}}
	switch r.Strategy {
	case "most_free":
		return out, nil
	case "priority":
		for _, id := range r.Accounts {
			if !slices.Contains(out.Accounts, id) {
				out.Accounts = append(out.Accounts, id)
			}
		}
		if n := len(out.Accounts); n == 0 || n > poolMaxMembers {
			return out, apperr.New(apperr.KindBadRequest, "Choose the accounts that receive uploads first")
		}
		return out, nil
	case "size_route":
		types, ok := cleanFileTypes(r.Types)
		if !ok || len(r.Accounts) != 1 || r.MinSize < 0 || r.MinSize > maxPoolUploadSize || r.MinSize == 0 && len(types) == 0 {
			return out, apperr.New(apperr.KindBadRequest, "Choose one account and a minimum size or valid file types")
		}
		out.Accounts, out.MinSize, out.Types = r.Accounts, r.MinSize, types
		return out, nil
	}
	return out, apperr.New(apperr.KindBadRequest, "Unknown upload routing strategy")
}

func (r poolRouting) preferred(u *poolUpload) []uuid.UUID {
	if r.Strategy == "size_route" && !(r.MinSize > 0 && u.Size >= r.MinSize) && !fileTypeMatches(r.Types, u.Name, u.Mime) {
		return nil
	}
	return r.Accounts
}

// pick returns the first preferred account with room, or else the usual one.
func (r poolRouting) pick(list []poolUploadAccount, u *poolUpload, reserved map[string]int64) *poolUploadAccount {
	for _, id := range r.preferred(u) {
		// Tried accounts stay listed, because their aliases are excluded too.
		one := slices.DeleteFunc(slices.Clone(list), func(a poolUploadAccount) bool { return a.ID != id && !slices.Contains(u.Tried, a.ID) })
		if best := pickPoolAccount(one, u.Tried, reserved, u.Size); best != nil {
			return best
		}
	}
	return pickPoolAccount(list, u.Tried, reserved, u.Size)
}

// savePoolRouting runs under lockPool, after a change of members.
func savePoolRouting(ctx context.Context, tx *sql.Tx, ws, user, id uuid.UUID, r poolRouting) error {
	pool, err := loadPool(ctx, tx, ws, id)
	if err != nil {
		return err
	}
	for _, account := range r.Accounts {
		if !slices.ContainsFunc(pool.Members, func(m poolMember) bool { return m.AccountID == account }) {
			return apperr.New(apperr.KindUnprocessable, "Uploads can only be routed to accounts of this pool")
		}
	}
	raw, err := json.Marshal(r)
	if err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, `UPDATE storage_pools SET upload_routing=$2::jsonb,updated_at=now() WHERE id=$1`, id, string(raw)); err != nil {
		return err
	}
	return recordPoolEvent(ctx, tx, poolEvent{Workspace: ws, Pool: id, Actor: user, Action: "updated"})
}
