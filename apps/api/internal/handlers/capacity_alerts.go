package handlers

import (
	"context"
	"database/sql"
	"fmt"
	"time"

	"cloudrive/api/internal/dtos"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

const (
	alertPercent = 85.0
	alertSoon    = 7 * 24 * time.Hour
)

// capacityAlert is one problem a person can act on. ID stays the same while
// the problem does, so clients can remember a dismissal.
type capacityAlert struct {
	ID        string     `json:"id"`
	Kind      string     `json:"kind"`       // account, capacity, sync or upload
	AccountID *uuid.UUID `json:"account_id"` // empty when no account could take an upload
	State     string     `json:"state"`
	Reason    string     `json:"reason"`
	Count     int        `json:"count"`
	Percent   *float64   `json:"used_percent"`
	At        time.Time  `json:"at"`
}

// alertState names the worst quota problem of a measured account.
func (v capacityView) alertState(now time.Time) string {
	if !v.usable || v.MeasuredAt == nil || v.Free == nil {
		return ""
	}
	switch {
	case *v.Free == 0:
		return "full"
	case *v.Free <= v.Reserve:
		return "reserve"
	case v.Level == "critical":
		return "critical"
	case *v.UsedPercent >= alertPercent:
		return "warning"
	case v.Forecast.ReserveAt != nil && v.Forecast.ReserveAt.Before(now.Add(alertSoon)):
		return "reserve_soon"
	}
	return ""
}

// quotaAlerts reports each shared quota once, by its newest measurement.
func quotaAlerts(list []capacityView, now time.Time) []capacityAlert {
	newest := map[uuid.UUID]capacityView{}
	for _, v := range list {
		if best, ok := newest[v.QuotaGroup]; v.usable && v.MeasuredAt != nil && (!ok || v.MeasuredAt.After(*best.MeasuredAt)) {
			newest[v.QuotaGroup] = v
		}
	}
	out := []capacityAlert{}
	for _, v := range list {
		if newest[v.QuotaGroup].AccountID != v.AccountID {
			continue
		}
		if state := v.alertState(now); state != "" {
			out = append(out, capacityAlert{ID: fmt.Sprintf("alert:capacity:%s:%s", v.QuotaGroup, state), Kind: "capacity",
				AccountID: &v.AccountID, State: state, Count: 1, Percent: v.UsedPercent, At: *v.MeasuredAt})
		}
	}
	return out
}

// failureAlerts lists lost connections, and syncs and smart uploads that
// failed at least twice in a week, counted from the last success.
func failureAlerts(ctx context.Context, q poolExec, ws uuid.UUID) ([]capacityAlert, error) {
	rows, err := q.QueryContext(ctx, `SELECT 'account',id,status,'',1,updated_at FROM storage_accounts
 WHERE workspace_id=$1 AND deleted_at IS NULL AND status<>'active'
UNION ALL
SELECT 'sync',a.id,m.status,m.reason,h.n,h.at FROM storage_accounts a JOIN providers p ON p.id=a.provider_id
 JOIN category_monitor m ON m.account_id=a.id
 CROSS JOIN LATERAL (SELECT count(*) AS n,max(created_at) AS at FROM category_history
  WHERE account_id=a.id AND action IN ('failed','warning') AND created_at>now()-interval '7 days'
   AND id>coalesce((SELECT max(id) FROM category_history WHERE account_id=a.id AND action='indexed'),0)) h
 WHERE a.workspace_id=$1 AND `+activeCategoryAccount+` AND NOT a.category_paused AND m.status IN ('failed','warning') AND h.n>1
UNION ALL
SELECT 'upload',u.account_id,'failed',u.reason,count(*),max(u.finished_at) FROM storage_pool_uploads u
 JOIN storage_pools o ON o.id=u.pool_id LEFT JOIN storage_accounts a ON a.id=u.account_id
 WHERE o.workspace_id=$1 AND a.deleted_at IS NULL AND u.state='failed' AND u.finished_at>now()-interval '7 days'
  AND NOT EXISTS (SELECT FROM storage_pool_uploads c JOIN storage_pools co ON co.id=c.pool_id WHERE co.workspace_id=$1
   AND c.state='completed' AND c.finished_at>u.finished_at AND (u.account_id IS NULL OR c.account_id=u.account_id))
 GROUP BY u.account_id,u.reason HAVING count(*)>1
ORDER BY 6 DESC`, ws)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []capacityAlert
	for rows.Next() {
		var a capacityAlert
		if err = rows.Scan(&a.Kind, &a.AccountID, &a.State, &a.Reason, &a.Count, &a.At); err != nil {
			return nil, err
		}
		account := "none"
		if a.AccountID != nil {
			account = a.AccountID.String()
		}
		// The time makes a new failure a new alert.
		a.ID = fmt.Sprintf("alert:%s:%s:%s:%s:%d", a.Kind, account, a.State, a.Reason, a.At.UnixMilli())
		out = append(out, a)
	}
	return out, rows.Err()
}

func (h *s3GatewayHandler) capacityAlerts(c fiber.Ctx) error {
	pools := &poolHandler{app: h.app}
	ws, user, err := pools.scope(c)
	if err != nil {
		return err
	}
	var alerts []capacityAlert
	err = pools.tx(c.Context(), ws, user, func(tx *sql.Tx) error {
		report, err := loadCapacity(c.Context(), tx, ws)
		if err != nil {
			return err
		}
		failures, err := failureAlerts(c.Context(), tx, ws)
		alerts = append(quotaAlerts(report.Accounts, time.Now()), failures...)
		return err
	})
	if err != nil {
		return err
	}
	return dtos.OK(c, alerts)
}
