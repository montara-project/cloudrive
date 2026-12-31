package handlers

import (
	"database/sql"
	"encoding/json"
	"errors"
	"strings"
	"unicode/utf8"

	"cloudrive/api/internal/dtos"
	"cloudrive/api/internal/lib/apperr"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

type directoryView struct {
	Name string            `json:"name"`
	View map[string]string `json:"view"`
}
type directoryPreferences struct {
	Revision int64                  `json:"revision"`
	Labels   map[uuid.UUID][]string `json:"labels"`
	Views    []directoryView        `json:"views"`
}

func validNames(names []string) bool {
	seen := map[string]bool{}
	for _, name := range names {
		if strings.TrimSpace(name) == "" || utf8.RuneCountInString(name) > 60 || seen[name] {
			return false
		}
		seen[name] = true
	}
	return true
}
func (p directoryPreferences) valid() bool {
	if p.Revision < 0 || p.Labels == nil || p.Views == nil {
		return false
	}
	for _, labels := range p.Labels {
		if len(labels) == 0 || !validNames(labels) {
			return false
		}
	}
	names := make([]string, 0, len(p.Views))
	for _, item := range p.Views {
		names = append(names, item.Name)
		if len(item.View) != 9 {
			return false
		}
		for _, key := range []string{"q", "provider", "pool", "status", "filter", "group", "sort", "dir", "label"} {
			if _, ok := item.View[key]; !ok {
				return false
			}
		}
	}
	return validNames(names)
}

func (h *storageAccountHandler) Directory(c fiber.Ctx) error {
	ws, err := h.readWorkspace(c, &dtos.ListStorageAccountsQuery{})
	if err != nil {
		return err
	}
	user, err := currentUser(c)
	if err != nil {
		return err
	}
	db := h.repo().DB
	if c.Method() == fiber.MethodPut {
		var p directoryPreferences
		if len(c.Body()) > 1<<20 || json.Unmarshal(c.Body(), &p) != nil || !p.valid() {
			return apperr.New(apperr.KindBadRequest, "Invalid account labels or saved views")
		}
		// Refuse stale writes so two devices cannot silently overwrite each other's changes.
		old := p.Revision
		p.Revision++
		data, err := json.Marshal(p)
		if err != nil {
			return err
		}
		var result sql.Result
		if old == 0 {
			result, err = db.ExecContext(c.Context(), `INSERT INTO account_directory_preferences(workspace_id,user_id,preferences) VALUES($1,$2,$3) ON CONFLICT DO NOTHING`, ws, user, data)
		} else {
			result, err = db.ExecContext(c.Context(), `UPDATE account_directory_preferences SET preferences=$3 WHERE workspace_id=$1 AND user_id=$2 AND (preferences->>'revision')::bigint=$4`, ws, user, data, old)
		}
		if err != nil {
			return err
		}
		if n, err := result.RowsAffected(); err != nil {
			return err
		} else if n == 0 {
			return apperr.New(apperr.KindConflict, "Preferences changed on another device. Review the latest changes and retry.")
		}
		return dtos.OK(c, p)
	}
	var data json.RawMessage
	err = db.QueryRowContext(c.Context(), `SELECT preferences FROM account_directory_preferences WHERE workspace_id=$1 AND user_id=$2`, ws, user).Scan(&data)
	if errors.Is(err, sql.ErrNoRows) {
		return dtos.OK(c, directoryPreferences{Labels: map[uuid.UUID][]string{}, Views: []directoryView{}})
	}
	if err != nil {
		return err
	}
	return dtos.OK(c, data)
}
