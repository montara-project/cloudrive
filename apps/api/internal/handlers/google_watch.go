package handlers

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"cloudrive/api/internal/app"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

const GoogleWatchPath = "/v1/webhooks/google-drive"

func watchAddress(origin string) string {
	u, err := url.Parse(origin)
	if err != nil || u.Scheme != "https" || u.User != nil || u.RawQuery != "" || u.ForceQuery || u.Fragment != "" || (u.Path != "" && u.Path != "/") {
		return ""
	}
	host := strings.ToLower(strings.TrimSuffix(u.Hostname(), "."))
	if !strings.Contains(host, ".") || strings.HasSuffix(host, ".localhost") || strings.HasSuffix(host, ".local") || net.ParseIP(host) != nil {
		return ""
	}
	return "https://" + u.Host + GoogleWatchPath
}

// The callback never trusts an account, drive, URI or payload from the sender.
// Resolve the channel against the current membership and grant on every wake.
const watchSources = `SELECT s.account_id,s.drive_id,s.page_token,a.category_epoch AS epoch
 FROM category_watch_sources s JOIN storage_accounts a ON a.id=s.account_id
 JOIN providers p ON p.id=a.provider_id JOIN workspaces w ON w.id=a.workspace_id
 WHERE ` + activeCategoryAccount + ` AND NOT a.category_paused AND w.deleted_at IS NULL AND p.slug='google_drive'
 AND p.protocol='oauth2_cloud' AND COALESCE(a.settings->>'root_folder_id','') IN ('','root')
 AND s.page_token<>'' AND EXISTS(SELECT FROM category_scans root
 WHERE root.account_id=a.id AND root.failure<>'denied')`

const watchQuota = `NOT EXISTS(SELECT FROM category_scans b WHERE b.account_id=s.account_id AND b.failure='quota')
 AND NOT EXISTS(SELECT FROM category_drive_scans b WHERE b.account_id=s.account_id AND b.failure='quota')`

func GoogleWatchCallback(a *app.Application) fiber.Handler {
	return watchCallback(a.DB, watchAddress(a.Config.Auth.BaseURL), a.Logger)
}

func watchCallback(db *sql.DB, address string, logger *slog.Logger) fiber.Handler {
	return func(c fiber.Ctx) error {
		id := c.Get("X-Goog-Channel-ID")
		parsed, err := uuid.Parse(id)
		token, resource := c.Get("X-Goog-Channel-Token"), c.Get("X-Goog-Resource-ID")
		state := c.Get("X-Goog-Resource-State")
		number, e := strconv.ParseInt(c.Get("X-Goog-Message-Number"), 10, 64)
		reject := func(reason string) error {
			logger.Warn("Google Drive notification rejected", "reason", reason)
			return c.SendStatus(fiber.StatusForbidden)
		}
		switch {
		case address == "":
			return reject("callback_disabled")
		case err != nil || id != parsed.String():
			return reject("invalid_channel_id")
		case len(token) != 43:
			return reject("missing_or_invalid_token")
		case len(resource) == 0 || len(resource) > 1024 || e != nil || number < 1 || (state != "sync" && state != "changed" && state != "change"):
			return reject("invalid_notification_headers")
		}
		digest := sha256.Sum256([]byte(token))
		ctx, cancel := context.WithTimeout(c.Context(), 2*time.Second)
		defer cancel()
		// A pending registration may receive sync before Google returns its resource ID.
		var reason string
		err = db.QueryRowContext(ctx, `WITH live AS (
    SELECT c.id FROM google_watch_channels c JOIN (`+watchSources+`) s USING(account_id,drive_id,epoch)
    WHERE c.id=$1 AND c.token_hash=$2 AND c.resource_id=$3 AND c.address=$4
      AND NOT c.retired AND c.expires_at>now()
  ), advanced AS (
    UPDATE google_watch_channels SET last_message=$5 WHERE NOT $6 AND id IN (SELECT id FROM live)
      AND NOT retired AND last_message<$5 RETURNING account_id,drive_id
  ), wake AS (
    INSERT INTO category_watch_wakes(account_id,drive_id) SELECT * FROM advanced ON CONFLICT DO NOTHING
  ) SELECT CASE
    WHEN EXISTS(SELECT FROM live) THEN ''
    WHEN $6 AND EXISTS(SELECT FROM google_watch_schedule WHERE pending_id=$1 AND pending_hash=$2 AND due>now()) THEN ''
    WHEN EXISTS(SELECT FROM google_watch_channels WHERE id=$1 AND (retired OR expires_at<=now())) THEN 'retired_or_expired'
    WHEN EXISTS(SELECT FROM google_watch_channels WHERE id=$1 AND token_hash=$2 AND resource_id=$3 AND address=$4) THEN 'inactive_source'
    WHEN EXISTS(SELECT FROM google_watch_channels WHERE id=$1) THEN 'channel_mismatch'
    ELSE 'unknown_channel' END`, parsed, digest[:], resource, address, number, state == "sync").Scan(&reason)
		if err != nil {
			return c.SendStatus(fiber.StatusServiceUnavailable)
		}
		if reason != "" {
			return reject(reason)
		}
		return c.SendStatus(fiber.StatusNoContent)
	}
}

type googleWatcher struct {
	db      *sql.DB
	address string
	client  *http.Client
	access  func(context.Context, uuid.UUID) (string, error)
}

func StartGoogleWatches(parent context.Context, a *app.Application) func() {
	address := watchAddress(a.Config.Auth.BaseURL)
	if address == "" || a.Connectors == nil || a.Connectors.Tokens == nil {
		return func() {}
	}
	w := googleWatcher{
		db: a.DB, address: address,
		client: &http.Client{Timeout: 12 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }},
		access: func(ctx context.Context, id uuid.UUID) (string, error) {
			creds, err := a.Connectors.Tokens.FreshFromVault(ctx, id, "google_drive")
			return creds.AccessToken, err
		},
	}
	ctx, cancel := context.WithCancel(parent)
	done := make(chan struct{})
	go func() {
		defer close(done)
		timer := time.NewTimer(time.Second)
		defer timer.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-timer.C:
				step, stop := context.WithTimeout(ctx, 20*time.Second)
				delay, err := w.runOnce(step)
				stop()
				if err != nil && ctx.Err() == nil {
					a.Logger.Warn("Google Drive watch delayed; category polling continues")
				}
				timer.Reset(delay)
			}
		}
	}()
	return func() {
		cancel()
		select {
		case <-done:
		case <-time.After(5 * time.Second):
		}
	}
}

type watchJob struct {
	account, epoch, id    uuid.UUID
	drive, page, resource string
}

var errWatchQuota = errors.New("watch quota")
var errWatchRequest = errors.New("watch request failed")

func (w googleWatcher) post(ctx context.Context, j watchJob, secret string) (string, time.Time, error) {
	access, err := w.access(ctx, j.account)
	if err != nil || access == "" {
		return "", time.Time{}, errWatchRequest
	}
	body := map[string]any{"id": j.id}
	path := "/channels/stop"
	if j.resource != "" {
		body["resourceId"] = j.resource
	} else {
		q := url.Values{"pageToken": {j.page}, "supportsAllDrives": {"true"}, "includeItemsFromAllDrives": {"true"}}
		if j.drive != "" {
			q.Set("driveId", j.drive)
		}
		path = "/changes/watch?" + q.Encode()
		body["address"], body["type"], body["token"] = w.address, "web_hook", secret
		body["expiration"] = strconv.FormatInt(time.Now().Add(6*24*time.Hour).UnixMilli(), 10)
	}
	data, _ := json.Marshal(body)
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, "https://www.googleapis.com/drive/v3"+path, bytes.NewReader(data))
	if err != nil {
		return "", time.Time{}, err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+access)
	res, err := w.client.Do(req)
	if err != nil {
		return "", time.Time{}, err
	}
	defer res.Body.Close()
	raw, err := io.ReadAll(io.LimitReader(res.Body, 64<<10))
	if err != nil {
		return "", time.Time{}, err
	}
	if res.StatusCode == 429 || res.StatusCode == 403 && (bytes.Contains(bytes.ToLower(raw), []byte("limit")) || bytes.Contains(bytes.ToLower(raw), []byte("quota"))) {
		return "", time.Time{}, errWatchQuota
	}
	if j.resource != "" && (res.StatusCode == 404 || res.StatusCode == 410 || res.StatusCode/100 == 2) {
		return "", time.Time{}, nil
	}
	var reply struct {
		ID         string
		ResourceID string
		Expiration json.Number
	}
	if res.StatusCode != 200 || json.Unmarshal(raw, &reply) != nil || reply.ID != j.id.String() || reply.ResourceID == "" {
		return "", time.Time{}, errWatchRequest
	}
	ms, err := reply.Expiration.Int64()
	if err != nil || ms <= time.Now().UnixMilli() || ms > time.Now().Add(7*24*time.Hour).UnixMilli() {
		return "", time.Time{}, errWatchRequest
	}
	return reply.ResourceID, time.UnixMilli(ms), nil
}

// Claim one operation across replicas without holding a connection during
// OAuth refresh or network I/O. A crashed process releases its lease in 30s.
func (w googleWatcher) runOnce(ctx context.Context) (time.Duration, error) {
	id := uuid.New()
	var token [32]byte
	rand.Read(token[:])
	secret := base64.RawURLEncoding.EncodeToString(token[:])
	hash := sha256.Sum256([]byte(secret))
	result, err := w.db.ExecContext(ctx, `UPDATE google_watch_schedule SET pending_id=$1,pending_hash=$2,due=now()+interval '30 seconds' WHERE due<=now()`, id, hash[:])
	if err != nil {
		return time.Minute, err
	}
	if n, _ := result.RowsAffected(); n == 0 {
		return 10 * time.Second, nil
	}
	delay, workErr := w.process(ctx, id, secret, hash[:])
	_, err = w.db.ExecContext(ctx, `UPDATE google_watch_schedule SET pending_id=NULL,pending_hash=NULL,due=now()+$2*interval '1 second' WHERE pending_id=$1`, id, delay.Seconds())
	return delay, errors.Join(err, workErr)
}

func (w googleWatcher) process(ctx context.Context, id uuid.UUID, secret string, hash []byte) (time.Duration, error) {
	// Never open a revoked account's credentials to stop its old channel.
	// Google expires unreachable channels automatically.
	_, err := w.db.ExecContext(ctx, `DELETE FROM google_watch_channels c WHERE expires_at<=now()
 OR NOT EXISTS(SELECT 1 `+categorySources+` AND a.id=c.account_id AND a.category_epoch=c.epoch AND p.slug='google_drive'
 AND EXISTS(SELECT FROM category_scans root WHERE root.account_id=a.id AND root.failure<>'denied'))`)
	if err != nil {
		return time.Minute, err
	}
	_, err = w.db.ExecContext(ctx, `UPDATE google_watch_channels c SET retired=true WHERE NOT retired AND
 (address<>$1 OR NOT EXISTS(SELECT FROM (`+watchSources+`) s WHERE (s.account_id,s.drive_id,s.epoch)=(c.account_id,c.drive_id,c.epoch)))`, w.address)
	if err != nil {
		return time.Minute, err
	}
	var j watchJob
	err = w.db.QueryRowContext(ctx, `SELECT id,account_id,resource_id FROM google_watch_channels s
 WHERE retired AND retry_at<=now() AND `+watchQuota+` ORDER BY retry_at LIMIT 1`).Scan(&j.id, &j.account, &j.resource)
	if err == nil {
		_, _, err = w.post(ctx, j, "")
		if err == nil {
			_, err = w.db.ExecContext(ctx, "DELETE FROM google_watch_channels WHERE id=$1", j.id)
		} else {
			_, dbErr := w.db.ExecContext(ctx, "UPDATE google_watch_channels SET retry_at=now()+interval '1 hour' WHERE id=$1", j.id)
			err = errors.Join(err, dbErr)
		}
		if errors.Is(err, errWatchQuota) {
			return 5 * time.Minute, err
		}
		return time.Second, err
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return time.Minute, err
	}
	_, err = w.db.ExecContext(ctx, "DELETE FROM google_watch_retries WHERE due<=now()")
	if err != nil {
		return time.Minute, err
	}
	j.id = id
	err = w.db.QueryRowContext(ctx, `SELECT s.account_id,s.drive_id,s.page_token,s.epoch FROM (`+watchSources+`) s
 LEFT JOIN google_watch_channels c ON c.account_id=s.account_id AND c.drive_id=s.drive_id AND NOT c.retired
 LEFT JOIN google_watch_retries r ON r.account_id=s.account_id AND r.drive_id=s.drive_id
 WHERE r.account_id IS NULL AND (c.id IS NULL OR c.expires_at<=now()+least(interval '30 minutes',(c.expires_at-c.created_at)/4))
 AND `+watchQuota+`
 ORDER BY c.expires_at NULLS FIRST,s.account_id,s.drive_id LIMIT 1`).Scan(&j.account, &j.drive, &j.page, &j.epoch)
	if errors.Is(err, sql.ErrNoRows) {
		return 30 * time.Second, nil
	}
	if err != nil {
		return time.Minute, err
	}
	resource, expires, err := w.post(ctx, j, secret)
	if err != nil {
		_, dbErr := w.db.ExecContext(ctx, `INSERT INTO google_watch_retries VALUES($1,$2,now()+interval '15 minutes') ON CONFLICT DO NOTHING`, j.account, j.drive)
		if errors.Is(err, errWatchQuota) {
			return 5 * time.Minute, errors.Join(err, dbErr)
		}
		return time.Second, errors.Join(err, dbErr)
	}
	// Swap only after successful registration. A failed renewal leaves the
	// previous channel live and duplicate notifications remain harmless.
	tx, err := w.db.BeginTx(ctx, nil)
	if err != nil {
		return time.Minute, err
	}
	defer tx.Rollback()
	_, err = tx.ExecContext(ctx, `UPDATE google_watch_channels SET retired=true WHERE account_id=$1 AND drive_id=$2 AND NOT retired`, j.account, j.drive)
	if err != nil {
		return time.Minute, err
	}
	_, err = tx.ExecContext(ctx, `INSERT INTO google_watch_channels(id,account_id,drive_id,epoch,address,token_hash,resource_id,expires_at)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8)`, id, j.account, j.drive, j.epoch, w.address, hash, resource, expires)
	if err != nil {
		return time.Minute, err
	}
	return time.Second, tx.Commit()
}
