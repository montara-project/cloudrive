package connectors

import (
	"context"
	"crypto/sha256"
	"encoding/json"

	"github.com/google/uuid"
)

// TransferIdentity is comparable across cache generations. Keep the vault
// digest private and never include it in status, logs or errors.
type TransferIdentity struct {
	account                  uuid.UUID
	protocol, slug, settings string
	credentials              [32]byte
}

func transferIdentity(a AccountInput, protocol, slug string, creds Credentials) TransferIdentity {
	// Expiring Google access tokens rotate during a transfer. A new refresh
	// grant, however, can point at an entirely different account.
	stable := creds
	if slug == "google_drive" {
		stable = Credentials{}
		for k, v := range creds {
			if k != "access_token" && k != "expires_at" {
				stable[k] = v
			}
		}
	}
	raw, _ := json.Marshal(stable)
	return TransferIdentity{a.ID, protocol, slug, string(a.Settings), sha256.Sum256(raw)}
}

// TransferEditor returns the editor and its own configuration in one cache
// snapshot, even when another request rebuilt the cache after For returned.
func (r *Registry) TransferEditor(ctx context.Context, a AccountInput, protocol, slug string) (DriveEditor, TransferIdentity, error) {
	if _, err := r.For(ctx, a, protocol, slug); err != nil {
		return nil, TransferIdentity{}, err
	}
	r.mu.RLock()
	e, ok := r.cache[a.ID]
	r.mu.RUnlock()
	id := e.transferIdentity
	if !ok || id.account != a.ID || id.protocol != protocol || id.slug != slug || id.settings != string(a.Settings) {
		return nil, TransferIdentity{}, ErrDenied
	}
	editor, ok := e.conn.(DriveEditor)
	if !ok {
		return nil, TransferIdentity{}, ErrNotSupported
	}
	return editor, id, nil
}

// GoogleDriveSettings returns the root configuration paired with this editor.
func (id TransferIdentity) GoogleDriveSettings() (json.RawMessage, bool) {
	if id.slug != "google_drive" || id.protocol != "oauth2_cloud" {
		return nil, false
	}
	return json.RawMessage(id.settings), true
}
