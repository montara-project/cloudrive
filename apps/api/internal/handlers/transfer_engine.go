package handlers

import (
	"context"
	"errors"
	"io/fs"
	"time"

	"cloudrive/api/internal/app"
	"cloudrive/api/internal/lib/connectors"
	"github.com/google/uuid"
)

// transferRef addresses one object. Google is addressed by ID, path-based
// providers by Key. Both empty is the account root.
type transferRef struct{ ID, Key string }

type transferNode struct {
	Ref                      transferRef
	Name                     string
	Folder                   bool
	Size                     int64 // -1 when unknown
	Version                  string
	Checksum                 string
	ModifiedAt               time.Time
	Unsupported, MoveBlocked string // reason codes, "" when allowed
	Shared                   bool   // other people or a link can open it
	Audience                 string // digest of who can, "" when unknown
}

type transferPage struct {
	Items []transferNode
	Next  string
}

type transferEndpoint struct {
	Account accountWithProvider
	Epoch   uuid.UUID
	Pool    bool // Account then only carries a name; the pool reserves its own space
	Conn    connectors.Connector
}

type transferFile struct {
	Key          uuid.UUID
	Source, Dest transferEndpoint
	Node         transferNode
	Parent       transferRef
	Name         string
	Move         bool // the source is trashed afterwards
	// Force is the reviewed Node.Audience that may lose access. Any other
	// audience still blocks the move.
	Force      string
	Checkpoint []byte
	Proof      []byte // last value given to SaveProof
	Authorize  func(context.Context) error
	Save       func(context.Context, []byte, int64) error
	// SaveProof stores what a retry and an undo need to know about the trash
	// request, before it is sent and with its result. Nil: nothing is hidden.
	SaveProof func(context.Context, []byte) error
	Throttle  func(context.Context, int) error
}

// transferEngine does the provider work. The queue owns order, state and
// permission; the engine owns verification and recovery by Key.
type transferEngine interface {
	Stat(context.Context, transferEndpoint, transferRef) (transferNode, error)
	List(ctx context.Context, ep transferEndpoint, folder transferRef, cursor string) (transferPage, error)
	EnsureFolder(ctx context.Context, ep transferEndpoint, parent transferRef, name string, key uuid.UUID) (transferNode, error)
	CopyFile(context.Context, transferFile) (transferNode, error)
	TrashSource(ctx context.Context, f transferFile, copied transferNode) error
	TrashFolder(ctx context.Context, f transferFile) error
	// RestoreSource takes f.Node out of Trash as recorded in f.Proof. It never
	// overwrites, and f.Dest is empty: the copy is not involved.
	RestoreSource(ctx context.Context, f transferFile) error
	Compare(a, b transferNode) string
	// CheckMove clears a node blocked as "shared" when everyone keeps access
	// in the existing destination folder f.Parent.
	CheckMove(context.Context, transferFile) error
	// Abandon closes an unfinished upload session. It never deletes a file.
	Abandon(context.Context, transferFile) error
}

// transferHolds reserves destination space together with pool uploads.
type transferHolds interface {
	Free(ctx context.Context, ws, account uuid.UUID) (*int64, error) // nil when the provider has no limit
	Reserve(ctx context.Context, id, ws, account uuid.UUID, bytes int64) error
	Confirm(ctx context.Context, id uuid.UUID) error
	Extend(ctx context.Context, id uuid.UUID) error
	Finish(ctx context.Context, id uuid.UUID, written bool) error
}

// Set by transfer_wiring.go. While either is nil the Transfer Center answers
// 503 and its worker does not start.
var (
	newTransferEngine func(*app.Application) transferEngine
	newTransferHolds  func(*app.Application) transferHolds
	transferPools     = map[string]transferPoolOpener{}
)

var (
	errTransferFull    = errors.New("destination has no room above its reserve")
	errTransferAccount = errors.New("storage account changed")
	errTransferRole    = errors.New("approver lost access")
	errTransferStopped = errors.New("transfer was paused, canceled or taken over")
)

// transferReason maps an error to a public code. final means that repeating
// the same request cannot help.
func transferReason(err error) (code string, final bool) {
	for _, r := range []struct {
		err   error
		code  string
		final bool
	}{
		{errTransferAccount, "account_changed", true},
		{errTransferRole, "denied", true},
		{errTransferFull, "storage_full", true},
		{ErrCapacityFull, "storage_full", true},
		{connectors.ErrMoverCopyChanged, "copy_changed", true},
		{connectors.ErrMoverUnconfirmed, "unconfirmed", true}, // also an ErrTransferChanged
		{connectors.ErrTransferNative, "native_file", true},
		{connectors.ErrTransferChanged, "changed", true},
		{connectors.ErrTransferLimit, "limit", true},
		{connectors.ErrCollision, "collision", true},
		{fs.ErrExist, "collision", true},
		{connectors.ErrMissing, "missing", true},
		{fs.ErrNotExist, "missing", true},
		{connectors.ErrVirtualBlob, "pool_file", true},         // also an ErrDenied
		{connectors.ErrMoverAudience, "sharing_changed", true}, // also an ErrDenied
		{connectors.ErrDenied, "denied", true},
		{connectors.ErrGoogleAccountDenied, "denied", true},
		{fs.ErrPermission, "denied", true},
		{connectors.ErrNotSupported, "move_unsupported", true},
		{connectors.ErrInvalidPath, "limit", true},
		{connectors.ErrPoolStorageFull, "storage_full", true},
		{connectors.ErrGoogleQuota, "quota", false},
	} {
		if errors.Is(err, r.err) {
			return r.code, r.final
		}
	}
	return "unavailable", false
}

var transferMessages = map[string]string{
	"native_file":      "Google Docs files must be exported first.",
	"shortcut":         "Shortcuts cannot be transferred.",
	"not_downloadable": "The owner does not allow downloading this file.",
	"not_owned":        "Only files owned by the source account can be moved.",
	"move_unsupported": "This provider does not support this operation safely.",
	"too_large":        "The file is larger than the supported limit.",
	"changed":          "The file changed or its copy could not be verified. The source was kept. An unverified copy may remain at the destination.",
	"shared":           "Other people use this item. Moving it would end their access, so it can only be copied.",
	"sharing_changed":  "Who can open this file changed after you reviewed it, so the original was kept. Create a new transfer to review it again.",
	"linked":           "This item has an active public link, so it can only be copied.",
	"bad_name":         "The destination cannot store this name.",
	"denied":           "Access was denied.",
	"account_changed":  "A storage account was disconnected or reconfigured. Create a new transfer.",
	"missing":          "The file or folder no longer exists.",
	"collision":        "The destination already has this name.",
	"quota":            "The provider limit was reached. The transfer continues later.",
	"storage_full":     "The destination has no space above its reserve.",
	"verification":     "The copy could not be verified. The source was kept.",
	"copy_changed":     "The original is in Trash or hidden by a version marker. The destination copy changed or disappeared. Try Restore originals or check the source version history.",
	"unconfirmed":      "The copy is safe, but the provider did not confirm what happened to the original. Check Trash or the source bucket’s version history for hidden files.",
	"unavailable":      "The storage provider did not complete the request.",
	"limit":            "The selection exceeds the transfer limits.",
	"not_empty":        "The source folder was kept because it still has content.",
	"pool_file":        "This file stores data of a storage pool. Transfer it from the pool instead.",
	"empty_folder":     "A pool cannot store an empty folder. The source folder was kept.",
	"parent":           "The parent folder was not transferred.",
	"canceled":         "Canceled before this item was transferred.",
	"internal":         "Unexpected error.",
	"check_plan":       "The files or conflicts differ from what was approved. Review the plan.",
}
