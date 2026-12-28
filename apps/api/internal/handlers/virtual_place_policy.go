package handlers

import (
	"cmp"
	"path"
	"slices"
	"strings"

	"github.com/google/uuid"
)

// virtualCandidate is one member of a pool that could take a write. Room is
// nil when nothing limits it, which is not proof of free space.
type virtualCandidate struct {
	Account  uuid.UUID
	Priority int
	Room     *int64
}

// virtualPick returns the account that takes the write, or uuid.Nil when
// none has room. last is the account that got the previous file.
func virtualPick(policy string, rules []virtualRuleInput, list []virtualCandidate, last uuid.UUID, key string, bytes, ruleSize int64) uuid.UUID {
	order := slices.Clone(list)
	slices.SortFunc(order, func(a, b virtualCandidate) int {
		return cmp.Or(cmp.Compare(a.Priority, b.Priority), slices.Compare(a.Account[:], b.Account[:]))
	})
	switch policy {
	case "most_free":
		slices.SortStableFunc(order, func(a, b virtualCandidate) int {
			if a.Room == nil || b.Room == nil {
				return cmp.Compare(virtualUnknown(a), virtualUnknown(b))
			}
			return cmp.Compare(*b.Room, *a.Room)
		})
	case "round_robin":
		if i := slices.IndexFunc(order, func(c virtualCandidate) bool { return c.Account == last }); i >= 0 {
			order = append(order[i+1:len(order):len(order)], order[:i+1]...)
		}
	case "rules":
		var matched []virtualCandidate
		for _, r := range rules {
			if i := slices.IndexFunc(order, func(c virtualCandidate) bool { return c.Account == r.AccountID }); i >= 0 && virtualMatches(r, key, ruleSize) {
				matched = append(matched, order[i])
			}
		}
		order = append(matched, order...)
	}
	for _, c := range order {
		if c.Room == nil || capacityFits(*c.Room, bytes) {
			return c.Account
		}
	}
	return uuid.Nil
}

func virtualUnknown(c virtualCandidate) int {
	if c.Room == nil {
		return 1
	}
	return 0
}

func virtualMatches(r virtualRuleInput, key string, size int64) bool {
	name := strings.ToLower(path.Base(key))
	return strings.HasPrefix(key, r.Prefix) && (r.MinBytes == nil || size >= *r.MinBytes) && (r.MaxBytes == nil || size <= *r.MaxBytes) &&
		(len(r.Extensions) == 0 || slices.ContainsFunc(r.Extensions, func(e string) bool {
			return strings.HasSuffix(name, "."+strings.ToLower(strings.TrimPrefix(e, ".")))
		}))
}
