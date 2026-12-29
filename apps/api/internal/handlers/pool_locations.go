package handlers

import (
	"context"
	"database/sql"
	"slices"

	"cloudrive/api/internal/dtos"
	"cloudrive/api/internal/lib/connectors"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

type poolLocation struct {
	connectors.PoolLocation
	AccountID uuid.UUID `json:"account_id"`
}

type poolLocations struct {
	Locations []poolLocation `json:"locations"`
	Partial   bool           `json:"partial"`
}

func locationTargets(pools []poolView) map[uuid.UUID]map[string]connectors.PoolLocationTarget {
	out := map[uuid.UUID]map[string]connectors.PoolLocationTarget{}
	for _, pool := range pools {
		owner := ""
		for _, m := range pool.Members {
			if m.Role == "owner" {
				owner = m.permissionID
				break
			}
		}
		for _, m := range pool.Members {
			if !m.usable() || owner == "" || m.permissionID == "" {
				continue
			}
			if out[m.AccountID] == nil {
				out[m.AccountID] = map[string]connectors.PoolLocationTarget{}
			}
			out[m.AccountID][pool.FolderID] = connectors.PoolLocationTarget{Member: m.permissionID, Owner: owner}
		}
	}
	return out
}

func (h *poolHandler) Locations(c fiber.Ctx) error {
	ws, user, err := h.scope(c)
	if err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(c.Context(), poolTimeout)
	defer cancel()
	accounts, err := h.accounts(ctx, ws)
	if err != nil {
		return err
	}
	pools, err := loadPools(ctx, h.app.DB, ws, nil)
	if err != nil {
		return err
	}
	targets := locationTargets(pools)
	accounts = slices.DeleteFunc(accounts, func(a poolAccount) bool { return len(targets[a.ID]) == 0 })
	results := make([]poolLocations, len(accounts))
	scan, stop := context.WithTimeout(ctx, poolGoogleTimeout)
	defer stop()
	poolEach(len(accounts), func(i int) {
		a := accounts[i]
		source, err := h.open(scan, a)
		reader, ok := source.(connectors.PoolLocationSource)
		if err != nil || !ok {
			results[i].Partial = true
			return
		}
		rows, partial := reader.PoolLocations(scan, targets[a.ID])
		results[i].Partial = partial
		for _, row := range rows {
			results[i].Locations = append(results[i].Locations, poolLocation{PoolLocation: row, AccountID: a.ID})
		}
	})
	// A membership or account can change while Google is resolving parent paths.
	response := poolLocations{Locations: []poolLocation{}, Partial: len(accounts) != len(targets)}
	err = h.tx(ctx, ws, user, func(tx *sql.Tx) error {
		if err := lockAccounts(ctx, tx, ws, accounts); err != nil {
			return err
		}
		fresh, err := loadPools(ctx, tx, ws, nil)
		if err != nil {
			return err
		}
		current := locationTargets(fresh)
		for _, r := range results {
			response.Partial = response.Partial || r.Partial
			for _, row := range r.Locations {
				t, ok := current[row.AccountID][row.FolderID]
				if ok && t == targets[row.AccountID][row.FolderID] {
					response.Locations = append(response.Locations, row)
				}
			}
		}
		return nil
	})
	if err != nil {
		return err
	}
	return dtos.OK(c, response)
}
