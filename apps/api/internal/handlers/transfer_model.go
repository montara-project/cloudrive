package handlers

import (
	"database/sql"
	"time"

	"github.com/google/uuid"
)

type TransferParty struct {
	AccountID *uuid.UUID `json:"account_id"`
	Name      string     `json:"name"`
	Provider  string     `json:"provider"`
}

type TransferTarget struct {
	TransferParty
	VirtualPoolID *uuid.UUID `json:"virtual_pool_id"`
	SharedPoolID  *uuid.UUID `json:"shared_pool_id"`
	ID            string     `json:"id"`
	Key           string     `json:"key"`
}

// TransferJob is the public view plus what the worker needs to run it.
type TransferJob struct {
	ID             uuid.UUID      `json:"id"`
	Operation      string         `json:"operation"`
	Origin         string         `json:"origin"`
	Status         string         `json:"status"`
	Reason         string         `json:"reason"`
	Message        string         `json:"message"`
	Source         TransferParty  `json:"source"`
	Destination    TransferTarget `json:"destination"`
	FileConflict   string         `json:"file_conflict"`
	FolderConflict string         `json:"folder_conflict"`
	BandwidthBPS   *int64         `json:"bandwidth_bps"`
	Plan           string         `json:"plan"`
	FilesTotal     int64          `json:"files_total"`
	FilesDone      int64          `json:"files_done"`
	FoldersTotal   int64          `json:"folders_total"`
	BytesTotal     int64          `json:"bytes_total"`
	BytesDone      int64          `json:"bytes_done"`
	BytesPerSecond int64          `json:"bytes_per_second"`
	Conflicts      int64          `json:"conflicts"`
	OpenConflicts  int64          `json:"open_conflicts"`
	Unsupported    int64          `json:"unsupported"`
	Skipped        int64          `json:"skipped"`
	Failed         int64          `json:"failed"`
	DestFree       *int64         `json:"destination_free_bytes"`
	Current        string         `json:"current"`
	Attempts       int            `json:"attempts"`
	RetryAt        *time.Time     `json:"retry_at"`
	Actions        []string       `json:"actions"`
	CreatedBy      uuid.UUID      `json:"created_by"`
	ApprovedBy     *uuid.UUID     `json:"approved_by"`
	CreatedAt      time.Time      `json:"created_at"`
	StartedAt      *time.Time     `json:"started_at"`
	FinishedAt     *time.Time     `json:"finished_at"`
	UndoAvailable  int64          `json:"undo_available"`
	UndoBlocked    int64          `json:"undo_blocked"`
	Undo           *TransferUndo  `json:"undo"`
	ForceMove      bool           `json:"force_move"`
	ItemName       string         `json:"item_name,omitempty"`
	ForceEligible  int64          `json:"force_eligible"`

	workspace, sourceEpoch, destEpoch uuid.UUID
	user                              uuid.NullUUID
	hash                              []byte
	auto                              bool
	maxBytes, retryable               int64
	selection                         []byte
	lease                             uuid.NullUUID
	restored                          int64
	sourceCurrent                     bool
}

func (j *TransferJob) move() bool          { return j.Operation == "move" }
func (j *TransferJob) parent() transferRef { return transferRef{j.Destination.ID, j.Destination.Key} }

const transferJobSelect = `SELECT j.id,j.workspace_id,j.user_id,j.created_by,j.request_hash,j.origin,j.operation,j.status,j.reason,
 j.file_conflict,j.folder_conflict,j.bandwidth_bps,j.source_account_id,j.source_epoch,j.source_name,j.source_provider,
 j.dest_account_id,j.dest_epoch,j.dest_name,j.dest_provider,j.dest_virtual_pool_id,j.dest_shared_pool_id,j.dest_id,j.dest_key,j.dest_free,j.selection,
 CASE WHEN j.plan<=0 THEN '' ELSE j.id::text||'.'||j.plan END,j.auto_approve,j.max_bytes,j.approved_by,
 CASE WHEN j.status IN ('scanning','running') AND j.lease_until>now() THEN j.bytes_per_second ELSE 0 END,
 j.attempts,CASE WHEN j.status IN ('scanning','queued','running') AND j.next_at>now() THEN j.next_at END,j.lease,
 j.created_at,j.started_at,j.finished_at,
 t.files,t.done,t.folders,t.bytes,t.moved,t.conflicts,t.open,t.unsupported,t.skipped,t.failed,t.retryable,COALESCE(t.current,''),
 CASE WHEN j.operation='move' THEN t.proven ELSE 0 END,CASE WHEN j.operation='move' THEN t.unproven ELSE 0 END,t.restored,
 EXISTS(SELECT 1 ` + categorySources + ` AND a.workspace_id=j.workspace_id AND a.id=j.source_account_id AND a.category_epoch=j.source_epoch),
 u.id,COALESCE(u.status,''),COALESCE(u.reason,''),u.finished_at,COALESCE(u.total,0),COALESCE(u.done,0),COALESCE(u.failed,0),
 j.force_move,CASE WHEN j.origin='manual' THEN t.eligible ELSE 0 END,t.item_name
 FROM storage_transfer_jobs j CROSS JOIN LATERAL (SELECT
  count(*) FILTER (WHERE NOT folder AND status<>'skipped') files,
  count(*) FILTER (WHERE NOT folder AND status='done') done,
  count(*) FILTER (WHERE folder AND status<>'skipped') folders,
  COALESCE(sum(GREATEST(size,0)) FILTER (WHERE NOT folder AND status<>'skipped'),0)::bigint bytes,
  COALESCE(sum(CASE WHEN created THEN GREATEST(size,0) ELSE bytes_done END) FILTER (WHERE NOT folder AND status<>'skipped'),0)::bigint moved,
  count(*) FILTER (WHERE conflict<>'' AND (NOT moot OR conflict='duplicate')) conflicts,
  count(*) FILTER (WHERE action='ask' AND status='pending' AND (NOT moot OR conflict='duplicate')) open,
  count(*) FILTER (WHERE unsupported<>'') unsupported,
  count(*) FILTER (WHERE status='skipped' AND unsupported='') skipped,
  count(*) FILTER (WHERE status='failed') failed,
  count(*) FILTER (WHERE status IN ('failed','pending','running','verified')) retryable,
  count(*) FILTER (WHERE proof<>'') proven,
  count(*) FILTER (WHERE status='done' AND reason='' AND proof='' AND restored_at IS NULL) unproven,
  count(*) FILTER (WHERE restored_at IS NOT NULL) restored,
  count(*) FILTER (WHERE shared_with<>'') eligible,
  CASE WHEN count(*)=1 THEN min(name) ELSE '' END item_name,
  min(path) FILTER (WHERE status='running') current
  FROM storage_transfer_items WHERE job_id=j.id) t` + transferUndoJoin

type rowScan interface{ Scan(...any) error }

func scanTransferJob(row rowScan) (*TransferJob, error) {
	var j TransferJob
	var source, dest, approved, undo uuid.NullUUID
	var retry, started, finished, undone sql.NullTime
	var u TransferUndo
	err := row.Scan(&j.ID, &j.workspace, &j.user, &j.CreatedBy, &j.hash, &j.Origin, &j.Operation, &j.Status, &j.Reason,
		&j.FileConflict, &j.FolderConflict, &j.BandwidthBPS, &source, &j.sourceEpoch, &j.Source.Name, &j.Source.Provider,
		&dest, &j.destEpoch, &j.Destination.Name, &j.Destination.Provider, &j.Destination.VirtualPoolID, &j.Destination.SharedPoolID, &j.Destination.ID, &j.Destination.Key, &j.DestFree, &j.selection,
		&j.Plan, &j.auto, &j.maxBytes, &approved, &j.BytesPerSecond, &j.Attempts, &retry, &j.lease, &j.CreatedAt, &started, &finished,
		&j.FilesTotal, &j.FilesDone, &j.FoldersTotal, &j.BytesTotal, &j.BytesDone, &j.Conflicts, &j.OpenConflicts,
		&j.Unsupported, &j.Skipped, &j.Failed, &j.retryable, &j.Current,
		&j.UndoAvailable, &j.UndoBlocked, &j.restored, &j.sourceCurrent, &undo, &u.Status, &u.Reason, &undone, &u.Total, &u.Done, &u.Failed, &j.ForceMove, &j.ForceEligible, &j.ItemName)
	if err != nil {
		return nil, err
	}
	if source.Valid {
		j.Source.AccountID = &source.UUID
	}
	if dest.Valid {
		j.Destination.AccountID = &dest.UUID
	}
	if approved.Valid {
		j.ApprovedBy = &approved.UUID
	}
	for _, t := range []struct {
		from sql.NullTime
		to   **time.Time
	}{{retry, &j.RetryAt}, {started, &j.StartedAt}, {finished, &j.FinishedAt}, {undone, &u.FinishedAt}} {
		if t.from.Valid {
			*t.to = &t.from.Time
		}
	}
	if undo.Valid {
		u.JobID, u.Message = undo.UUID, transferUndoMessage(u.Reason)
		j.Undo = &u
	}
	j.Message = transferMessages[j.Reason]
	j.Actions = j.actions()
	return &j, nil
}

func (j *TransferJob) actions() []string {
	if j.Operation == "restore" { // undo again starts a new one for what is left
		if j.FinishedAt == nil && j.Status != "canceled" {
			return []string{"cancel"}
		}
		return []string{}
	}
	out := j.stateActions()
	if j.undoable() {
		out = append(out, "undo")
	}
	return out
}

func (j *TransferJob) stateActions() []string {
	switch j.Status {
	case "scanning", "queued", "running":
		return []string{"pause", "cancel"}
	case "paused":
		return []string{"resume", "cancel"}
	case "review":
		out := []string{"cancel"}
		if j.Conflicts > 0 {
			out = append(out, "resolve")
		}
		if j.OpenConflicts == 0 && j.FilesTotal+j.FoldersTotal > 0 {
			out = append(out, "approve")
		}
		return out
	case "failed", "completed_with_errors":
		// Running a move again would trash what an undo has restored.
		if j.Reason != "account_changed" && j.restored == 0 && (j.Undo == nil || j.Undo.FinishedAt != nil) && (j.retryable > 0 || j.Plan == "") {
			return []string{"retry"}
		}
	}
	return []string{}
}

type transferItem struct {
	ID         int64  `json:"id"`
	Path       string `json:"path"`
	Name       string `json:"name"`
	Folder     bool   `json:"folder"`
	Bytes      *int64 `json:"size"`
	Status     string `json:"status"`
	Conflict   string `json:"conflict"`
	Action     string `json:"action"`
	Reason     string `json:"reason"`
	Message    string `json:"message"`
	BytesDone  int64  `json:"bytes_done"`
	TargetName string `json:"target_name"`
	Undo       string `json:"undo"`
	UndoReason string `json:"undo_reason"`
	UndoText   string `json:"undo_message"`

	parent     sql.NullInt64
	key        uuid.UUID
	depth      int
	node       transferNode
	exist      transferRef
	created    bool
	dest       transferNode
	checkpoint string
	proof      string // sealed
	sharedWith string
	attempts   int
	// Where the item goes: its parent's destination, or the job's.
	into transferRef
}

// transferItemSelect applies moot conflicts: below a new folder an item is
// simply copied under its own name.
const transferItemSelect = `SELECT i.id,i.parent_id,i.item_key,i.depth,i.path,i.source_id,i.source_key,i.name,i.folder,i.size,i.version,i.checksum,i.modified_at,
 CASE WHEN i.moot AND i.conflict<>'duplicate' THEN '' ELSE i.conflict END,
 CASE WHEN i.moot AND i.conflict<>'duplicate' THEN 'copy' ELSE i.action END,
 CASE WHEN i.action='rename' AND (NOT i.moot OR i.conflict='duplicate') THEN i.target_name ELSE i.name END,
 i.exist_id,i.exist_key,i.status,i.reason,i.created,i.dest_id,i.dest_key,i.dest_version,i.dest_checksum,i.dest_size,i.bytes_done,i.checkpoint,i.attempts,
 COALESCE(p.dest_id,j.dest_id),COALESCE(p.dest_key,j.dest_key),i.proof,i.shared_with,
 CASE WHEN j.operation<>'move' THEN '' WHEN i.restored_at IS NOT NULL THEN 'restored' WHEN u.status IN ('pending','running') THEN 'pending' WHEN u.status='failed' THEN 'failed'
  WHEN i.proof<>'' THEN 'available' WHEN i.status='done' AND i.reason='' THEN 'blocked' ELSE '' END,
 CASE WHEN i.restored_at IS NULL AND u.status='failed' THEN u.reason ELSE '' END
 FROM storage_transfer_items i JOIN storage_transfer_jobs j ON j.id=i.job_id LEFT JOIN storage_transfer_items p ON p.id=i.parent_id
 LEFT JOIN LATERAL (SELECT status,reason FROM storage_transfer_items WHERE undo_of=i.id ORDER BY id DESC LIMIT 1) u ON true `

func scanTransferItem(row rowScan) (*transferItem, error) {
	var i transferItem
	var modified sql.NullTime
	err := row.Scan(&i.ID, &i.parent, &i.key, &i.depth, &i.Path, &i.node.Ref.ID, &i.node.Ref.Key, &i.Name, &i.Folder, &i.node.Size, &i.node.Version, &i.node.Checksum, &modified,
		&i.Conflict, &i.Action, &i.TargetName, &i.exist.ID, &i.exist.Key, &i.Status, &i.Reason, &i.created,
		&i.dest.Ref.ID, &i.dest.Ref.Key, &i.dest.Version, &i.dest.Checksum, &i.dest.Size, &i.BytesDone, &i.checkpoint, &i.attempts, &i.into.ID, &i.into.Key, &i.proof, &i.sharedWith, &i.Undo, &i.UndoReason)
	if err != nil {
		return nil, err
	}
	i.node.Name, i.node.Folder, i.node.ModifiedAt = i.Name, i.Folder, modified.Time
	i.dest.Name, i.dest.Folder = i.TargetName, i.Folder
	if !i.Folder && i.node.Size >= 0 {
		i.Bytes = &i.node.Size
	}
	i.Message, i.UndoText = transferMessages[i.Reason], transferUndoMessage(i.UndoReason)
	return &i, nil
}

func collectTransfers[T any](rows *sql.Rows, err error, scan func(rowScan) (*T, error)) ([]*T, error) {
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []*T{}
	for rows.Next() {
		v, err := scan(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, v)
	}
	return out, rows.Err()
}
