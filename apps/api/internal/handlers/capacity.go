package handlers

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"slices"
	"strconv"
	"time"

	"cloudrive/api/internal/dtos"
	"cloudrive/api/internal/lib/apperr"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

type capacityView struct {
	AccountID        uuid.UUID        `json:"account_id"`
	Name             string           `json:"name"`
	Email            *string          `json:"email"`
	Provider         string           `json:"provider"`
	Status           string           `json:"status"`
	MeasuredAt       *time.Time       `json:"measured_at"`
	Failure          string           `json:"failure"`
	QuotaKind        string           `json:"quota_kind"`
	QuotaGroup       uuid.UUID        `json:"quota_group"`
	Partial          bool             `json:"partial"`
	Total            *int64           `json:"total_bytes"`
	Used             *int64           `json:"used_bytes"`
	Drive            *int64           `json:"drive_bytes"`
	Trash            *int64           `json:"trash_bytes"`
	Other            *int64           `json:"other_bytes"`
	Free             *int64           `json:"free_bytes"`
	Reserve          int64            `json:"reserve_bytes"`
	ReserveIsDefault bool             `json:"reserve_is_default"`
	ReserveSetting   *int64           `json:"reserve_setting_bytes"`
	Pending          int64            `json:"pending_bytes"`
	Available        *int64           `json:"available_bytes"`
	UsedPercent      *float64         `json:"used_percent"`
	Level            string           `json:"level"`
	Warning          int              `json:"warning_percent"`
	Critical         int              `json:"critical_percent"`
	Target           int              `json:"target_percent"`
	OverTarget       *int64           `json:"over_target_bytes"`
	Forecast         capacityForecast `json:"forecast"`
	identity         string
	usable           bool
}

type capacityTotals struct {
	Accounts  int   `json:"accounts"`
	Measured  int   `json:"measured"`
	Total     int64 `json:"total_bytes"`
	Used      int64 `json:"used_bytes"`
	Free      int64 `json:"free_bytes"`
	Available int64 `json:"available_bytes"`
	Reserve   int64 `json:"reserve_bytes"`
	Warning   int   `json:"warning"`
	Critical  int   `json:"critical"`
}

type capacityReport struct {
	Totals   capacityTotals `json:"totals"`
	Accounts []capacityView `json:"accounts"`
}

// RegisterCapacity mounts the admin-only capacity dashboard and its settings.
func (h *s3GatewayHandler) RegisterCapacity(v1 fiber.Router, auth fiber.Handler) {
	const path = "/workspaces/:wsId/manager/capacity"
	v1.Get(path, auth, h.capacityList)
	v1.Get(path+"/alerts", auth, h.capacityAlerts)
	v1.Post(path+"/refresh", auth, h.capacityRefresh)
	v1.Put(path+"/accounts/:accountId", auth, h.capacityUpdate)
	v1.Get(path+"/accounts/:accountId/history", auth, h.capacityHistory)
}

func (v *capacityView) derive() {
	v.Level = "unknown"
	if v.Used != nil && v.Drive != nil && (v.QuotaKind == "personal" || v.QuotaKind == "unlimited") {
		other := max(*v.Used-*v.Drive, 0)
		v.Other = &other
	}
	if v.Used == nil || v.Total == nil {
		return
	}
	free := max(*v.Total-*v.Used, 0)
	v.Free = &free
	if v.usable {
		available := max(*v.Total-*v.Used-v.Reserve-v.Pending, 0)
		v.Available = &available
	}
	percent := 100.0
	if *v.Total > 0 {
		percent = float64(*v.Used) * 100 / float64(*v.Total)
	}
	over := max(*v.Used-int64(float64(*v.Total)*float64(v.Target)/100), 0)
	v.UsedPercent, v.OverTarget = &percent, &over
	switch {
	case percent >= float64(v.Critical):
		v.Level = "critical"
	case percent >= float64(v.Warning):
		v.Level = "warning"
	default:
		v.Level = "ok"
	}
}

// capacityTotal counts each quota once, by its newest measurement.
func capacityTotal(list []capacityView) capacityTotals {
	out := capacityTotals{Accounts: len(list)}
	newest := map[uuid.UUID]capacityView{}
	for _, v := range list {
		if v.MeasuredAt == nil {
			continue
		}
		out.Measured++
		if best, ok := newest[v.QuotaGroup]; !ok || v.MeasuredAt.After(*best.MeasuredAt) {
			newest[v.QuotaGroup] = v
		}
	}
	for _, v := range newest {
		if v.Total == nil {
			continue
		}
		out.Total, out.Used, out.Free, out.Reserve = out.Total+*v.Total, out.Used+*v.Used, out.Free+*v.Free, out.Reserve+v.Reserve
		if v.Available != nil {
			out.Available += *v.Available
		}
		switch v.Level {
		case "warning":
			out.Warning++
		case "critical":
			out.Critical++
		}
	}
	return out
}

func loadCapacity(ctx context.Context, q poolExec, ws uuid.UUID) (capacityReport, error) {
	report := capacityReport{Accounts: []capacityView{}}
	rows, err := q.QueryContext(ctx, `SELECT a.id,a.display_name,a.account_email,p.slug,a.status,`+activeCategoryAccount+`,c.measured_at,coalesce(c.failure,''),
 coalesce(c.kind,''),coalesce(c.identity,''),coalesce(s.partial,false),s.total_bytes,s.used_bytes,s.drive_bytes,s.trash_bytes,
 storage_capacity_reserve(a.id,coalesce(c.identity,'')),c.reserve_bytes IS NULL,c.reserve_bytes,coalesce(c.warning_percent,80),coalesce(c.critical_percent,90),coalesce(c.target_percent,70),
 (SELECT coalesce(sum(size),0)::bigint FROM `+capacityWrites+` x WHERE x.identity=c.identity AND c.identity<>'' AND (open OR finished_at>c.measured_at))
 FROM storage_accounts a JOIN providers p ON p.id=a.provider_id LEFT JOIN storage_capacity_accounts c ON c.account_id=a.id
 LEFT JOIN LATERAL (SELECT * FROM storage_capacity_samples WHERE account_id=a.id ORDER BY day DESC LIMIT 1) s ON true
 WHERE a.workspace_id=$1 AND a.deleted_at IS NULL ORDER BY lower(a.display_name),a.id`, ws)
	if err != nil {
		return report, err
	}
	defer rows.Close()
	groups := map[string]uuid.UUID{}
	for rows.Next() {
		var v capacityView
		if err = rows.Scan(&v.AccountID, &v.Name, &v.Email, &v.Provider, &v.Status, &v.usable, &v.MeasuredAt, &v.Failure, &v.QuotaKind, &v.identity, &v.Partial,
			&v.Total, &v.Used, &v.Drive, &v.Trash, &v.Reserve, &v.ReserveIsDefault, &v.ReserveSetting, &v.Warning, &v.Critical, &v.Target, &v.Pending); err != nil {
			return report, err
		}
		v.QuotaGroup = v.AccountID
		if v.identity != "" {
			if first, ok := groups[v.identity]; ok {
				v.QuotaGroup = first
			} else {
				groups[v.identity] = v.AccountID
			}
		}
		v.derive()
		report.Accounts = append(report.Accounts, v)
	}
	if err = rows.Err(); err != nil {
		return report, err
	}
	rows.Close()
	samples, err := loadCapacitySamples(ctx, q, ws, uuid.Nil, capacityTrendDays)
	if err != nil {
		return report, err
	}
	for i := range report.Accounts {
		v := &report.Accounts[i]
		v.Forecast = forecastCapacity(samples[v.AccountID], v.Reserve, v.Warning, v.Critical)
	}
	report.Totals = capacityTotal(report.Accounts)
	return report, nil
}

// loadCapacitySamples returns each account's daily samples, oldest first.
func loadCapacitySamples(ctx context.Context, q poolExec, ws, account uuid.UUID, days int) (map[uuid.UUID][]capacitySample, error) {
	rows, err := q.QueryContext(ctx, `SELECT s.account_id,to_char(s.day,'YYYY-MM-DD'),s.measured_at,s.total_bytes,s.used_bytes,s.drive_bytes,s.trash_bytes,s.partial
 FROM storage_capacity_samples s JOIN storage_accounts a ON a.id=s.account_id
 WHERE a.workspace_id=$1 AND a.deleted_at IS NULL AND ($2 OR a.id=$3) AND s.day>(now() AT TIME ZONE 'UTC')::date-$4::int ORDER BY s.account_id,s.day`,
		ws, account == uuid.Nil, account, days)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[uuid.UUID][]capacitySample{}
	for rows.Next() {
		var id uuid.UUID
		var s capacitySample
		if err = rows.Scan(&id, &s.Day, &s.MeasuredAt, &s.Total, &s.Used, &s.Drive, &s.Trash, &s.Partial); err != nil {
			return nil, err
		}
		out[id] = append(out[id], s)
	}
	return out, rows.Err()
}

func (h *s3GatewayHandler) capacityReport(ctx context.Context, ws, user uuid.UUID) (report capacityReport, err error) {
	err = (&poolHandler{app: h.app}).tx(ctx, ws, user, func(tx *sql.Tx) error {
		report, err = loadCapacity(ctx, tx, ws)
		return err
	})
	return report, err
}

func (h *s3GatewayHandler) capacityList(c fiber.Ctx) error {
	ws, user, err := (&poolHandler{app: h.app}).scope(c)
	if err != nil {
		return err
	}
	report, err := h.capacityReport(c.Context(), ws, user)
	if err != nil {
		return err
	}
	return dtos.OK(c, report)
}

func (h *s3GatewayHandler) capacityRefresh(c fiber.Ctx) error {
	pools := &poolHandler{app: h.app}
	ws, user, err := pools.scope(c)
	if err != nil {
		return err
	}
	var in struct {
		Accounts []uuid.UUID `json:"account_ids"`
	}
	if len(c.Body()) > 8192 || len(c.Body()) > 0 && json.Unmarshal(c.Body(), &in) != nil || len(in.Accounts) > capacityBatch {
		return apperr.New(apperr.KindBadRequest, "Choose at most %d accounts", capacityBatch)
	}
	ids := make([]string, len(in.Accounts))
	for i, id := range in.Accounts {
		ids[i] = id.String()
	}
	ctx, cancel := context.WithTimeout(c.Context(), poolTimeout)
	defer cancel()
	var due []uuid.UUID
	if err = pools.tx(ctx, ws, user, func(tx *sql.Tx) (err error) {
		due, err = claimCapacity(ctx, tx, ws, ids, capacityManual, capacityManual)
		return err
	}); err != nil {
		return err
	}
	measureCapacities(ctx, h.app, due)
	report, err := h.capacityReport(c.Context(), ws, user) // the role again: measuring took time
	if err != nil {
		return err
	}
	return dtos.OK(c, report)
}

func (h *s3GatewayHandler) capacityUpdate(c fiber.Ctx) error {
	pools := &poolHandler{app: h.app}
	ws, user, err := pools.scope(c)
	if err != nil {
		return err
	}
	id, err := pathID(c, "accountId", "Invalid account id")
	if err != nil {
		return err
	}
	var in struct {
		Reserve  *int64 `json:"reserve_bytes"`
		Warning  int    `json:"warning_percent"`
		Critical int    `json:"critical_percent"`
		Target   int    `json:"target_percent"`
	}
	if len(c.Body()) > 4096 || json.Unmarshal(c.Body(), &in) != nil {
		return apperr.New(apperr.KindBadRequest, "Invalid capacity settings")
	}
	if in.Target < 1 || in.Target >= in.Warning || in.Warning >= in.Critical || in.Critical > 100 {
		return apperr.New(apperr.KindBadRequest, "Percentages must be whole numbers with target below warning and warning below critical")
	}
	if in.Reserve != nil && (*in.Reserve < 0 || *in.Reserve > maxPoolUploadSize) {
		return apperr.New(apperr.KindBadRequest, "The reserve must be between 0 and 5 TB")
	}
	var view capacityView
	err = pools.tx(c.Context(), ws, user, func(tx *sql.Tx) error {
		err := tx.QueryRowContext(c.Context(), `INSERT INTO storage_capacity_accounts(account_id,reserve_bytes,warning_percent,critical_percent,target_percent)
 SELECT id,$3,$4,$5,$6 FROM storage_accounts WHERE id=$1 AND workspace_id=$2 AND deleted_at IS NULL FOR SHARE
 ON CONFLICT(account_id) DO UPDATE SET reserve_bytes=excluded.reserve_bytes,warning_percent=excluded.warning_percent,
 critical_percent=excluded.critical_percent,target_percent=excluded.target_percent RETURNING account_id`,
			id, ws, in.Reserve, in.Warning, in.Critical, in.Target).Scan(&id)
		if errors.Is(err, sql.ErrNoRows) {
			return apperr.ErrNotFound
		}
		if err != nil {
			return err
		}
		report, err := loadCapacity(c.Context(), tx, ws)
		if err != nil {
			return err
		}
		view = report.Accounts[slices.IndexFunc(report.Accounts, func(v capacityView) bool { return v.AccountID == id })]
		return nil
	})
	if err != nil {
		return err
	}
	return dtos.OK(c, view)
}

func (h *s3GatewayHandler) capacityHistory(c fiber.Ctx) error {
	pools := &poolHandler{app: h.app}
	ws, user, err := pools.scope(c)
	if err != nil {
		return err
	}
	id, err := pathID(c, "accountId", "Invalid account id")
	if err != nil {
		return err
	}
	days, err := strconv.Atoi(c.Query("days", "30"))
	if err != nil || days < 1 || days > capacityDays {
		return apperr.New(apperr.KindBadRequest, "Days must be between 1 and %d", capacityDays)
	}
	samples, forecast := []capacitySample{}, capacityForecast{}
	err = pools.tx(c.Context(), ws, user, func(tx *sql.Tx) error {
		report, err := loadCapacity(c.Context(), tx, ws)
		if err != nil {
			return err
		}
		i := slices.IndexFunc(report.Accounts, func(v capacityView) bool { return v.AccountID == id })
		if i < 0 {
			return apperr.ErrNotFound
		}
		forecast = report.Accounts[i].Forecast
		list, err := loadCapacitySamples(c.Context(), tx, ws, id, days)
		samples = append(samples, list[id]...)
		return err
	})
	if err != nil {
		return err
	}
	return dtos.OK(c, fiber.Map{"samples": samples, "forecast": forecast})
}
