package handlers

import (
	"database/sql"
	"encoding/json"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"unicode/utf8"

	"cloudrive/api/internal/dtos"
	"cloudrive/api/internal/lib"
	"cloudrive/api/internal/lib/apperr"
	"github.com/gofiber/fiber/v3"
)

// A preset describes setup only. No credentials or access grants are stored here.
type providerPreset struct {
	Kind     string `json:"kind"`
	Name     string `json:"name"`
	Endpoint string `json:"endpoint,omitempty"`
	Region   string `json:"region,omitempty"`
}

var presetNames = map[string]string{
	"b2": "Backblaze B2", "mega": "MEGA", "terabox": "TeraBox",
	"proton_drive": "Proton Drive", "pcloud": "pCloud", "cloudgate": "CloudGate",
}
var regionName = regexp.MustCompile(`^[a-zA-Z0-9][a-zA-Z0-9._-]{0,62}$`)

func (p *providerPreset) normalize() bool {
	if name, ok := presetNames[p.Kind]; ok {
		p.Name = name
		return p.Endpoint == "" && p.Region == ""
	}
	p.Name = strings.TrimSpace(p.Name)
	p.Region = strings.TrimSpace(p.Region)
	if p.Kind != "s3" || p.Name == "" || utf8.RuneCountInString(p.Name) > 80 || strings.ContainsAny(p.Name, "\r\n\x00") || !regionName.MatchString(p.Region) || len(p.Endpoint) > 512 {
		return false
	}
	for _, name := range presetNames {
		if strings.EqualFold(name, p.Name) {
			return false
		}
	}
	u, err := url.Parse(p.Endpoint)
	if err != nil || (u.Scheme != "https" && u.Scheme != "http") || u.Hostname() == "" || u.User != nil || (u.Path != "" && u.Path != "/") || strings.ContainsAny(p.Endpoint, "?#\\%") || strings.HasSuffix(u.Host, ":") {
		return false
	}
	if port := u.Port(); port != "" {
		n, err := strconv.Atoi(port)
		if err != nil || n < 1 || n > 65535 {
			return false
		}
	}
	p.Endpoint = u.Scheme + "://" + strings.ToLower(u.Host)
	return true
}

func (h *storageAccountHandler) ProviderPresets(c fiber.Ctx) error {
	ws, err := h.readWorkspace(c, &dtos.ListStorageAccountsQuery{})
	if err != nil {
		return err
	}
	ctx := c.Context()
	db := h.app.DB
	if c.Method() == fiber.MethodPost {
		uid, err := currentUser(c)
		if err != nil {
			return err
		}
		workspace, err := h.app.Repositories.Workspace.Get(ctx, ws)
		if err != nil {
			return err
		}
		if _, err = requireOrgMember(ctx, h.app, workspace.OrganizationID, uid, "owner", "admin"); err != nil {
			return err
		}
		var presets []providerPreset
		if len(c.Body()) > 16384 || json.Unmarshal(c.Body(), &presets) != nil || len(presets) == 0 || len(presets) > 10 {
			return apperr.New(apperr.KindBadRequest, "Choose up to ten providers")
		}
		for i := range presets {
			if !presets[i].normalize() {
				return apperr.New(apperr.KindBadRequest, "Invalid provider name, S3 endpoint or region")
			}
		}
		err = lib.WithTransaction(ctx, db, func(tx *sql.Tx) error {
			for _, p := range presets {
				result, err := tx.ExecContext(ctx, `INSERT INTO workspace_provider_presets(workspace_id,kind,name,endpoint,region)
     SELECT $1,$2,$3,$4,$5 WHERE NOT EXISTS (SELECT 1 FROM providers WHERE deleted_at IS NULL AND lower(name)=lower($3))
     ON CONFLICT DO NOTHING`, ws, p.Kind, p.Name, p.Endpoint, p.Region)
				if err != nil {
					return err
				}
				if n, err := result.RowsAffected(); err != nil {
					return err
				} else if n == 0 {
					return apperr.New(apperr.KindConflict, "This provider or endpoint is already available")
				}
			}
			return nil
		})
		if err != nil {
			return err
		}
		return dtos.OK(c, presets)
	}
	rows, err := db.QueryContext(ctx, `SELECT kind,name,endpoint,region FROM workspace_provider_presets WHERE workspace_id=$1 ORDER BY created_at,name`, ws)
	if err != nil {
		return err
	}
	defer rows.Close()
	result := []providerPreset{}
	for rows.Next() {
		var p providerPreset
		if err := rows.Scan(&p.Kind, &p.Name, &p.Endpoint, &p.Region); err != nil {
			return err
		}
		result = append(result, p)
	}
	if err := rows.Err(); err != nil {
		return err
	}
	return dtos.OK(c, result)
}
