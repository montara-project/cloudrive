package handlers

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"path"
	"strings"

	"cloudrive/api/internal/lib/connectors"
)

type transferFolder struct {
	id    int64 // 0 is the selection itself
	path  string
	depth int
	ref   transferRef
	exist *transferRef // the destination folder when it already exists
}

// scan reads the selected trees and records the plan. Every folder is stored
// in one transaction, so an interrupted scan continues without duplicates.
func (t *transferCenter) scan(ctx context.Context, j *TransferJob, src, dst transferEndpoint) error {
	var roots, items int
	if err := t.db.QueryRowContext(ctx, `SELECT count(*) FILTER (WHERE parent_id IS NULL),count(*) FROM storage_transfer_items WHERE job_id=$1`, j.ID).Scan(&roots, &items); err != nil {
		return err
	}
	if roots == 0 {
		into, err := t.engine.Stat(ctx, dst, j.parent())
		if err != nil {
			return err
		}
		if !into.Folder {
			return connectors.ErrInvalidPath
		}
		var free *int64 // nil is shown as unknown; every file still reserves its space
		if !dst.Pool {
			if free, err = t.holds.Free(ctx, j.workspace, dst.Account.ID); err != nil {
				free = nil
			}
		}
		if _, err = t.db.ExecContext(ctx, `UPDATE storage_transfer_jobs SET dest_free=$3 WHERE id=$1 AND lease=$2`, j.ID, j.lease, free); err != nil {
			return err
		}
		var selected []TransferItem
		if err = json.Unmarshal(j.selection, &selected); err != nil {
			return err
		}
		nodes := make([]transferNode, 0, len(selected))
		for _, s := range selected {
			n, err := t.engine.Stat(ctx, src, transferRef{s.ID, s.Key})
			if errors.Is(err, connectors.ErrMissing) {
				n = transferNode{Ref: transferRef{s.ID, s.Key}, Name: path.Base("/" + s.Key), Folder: s.Folder, Size: -1, Unsupported: "missing"}
				if s.Key == "" {
					n.Name = s.ID
				}
			} else if err != nil {
				return err
			} else if s.Size != nil && n.Size != *s.Size || s.Checksum != "" && n.Checksum != s.Checksum {
				j.auto = false
			}
			nodes = append(nodes, n)
		}
		parent := j.parent()
		if err = t.place(ctx, j, src, dst, transferFolder{exist: &parent}, nodes, &items); err != nil {
			return err
		}
	}
	for {
		var f transferFolder
		var conflict, action string
		var exist transferRef
		err := t.db.QueryRowContext(ctx, `SELECT id,path,depth,source_id,source_key,conflict,action,exist_id,exist_key FROM storage_transfer_items
 WHERE job_id=$1 AND folder AND NOT scanned AND unsupported='' ORDER BY id LIMIT 1`, j.ID).Scan(&f.id, &f.path, &f.depth, &f.ref.ID, &f.ref.Key, &conflict, &action, &exist.ID, &exist.Key)
		if errors.Is(err, sql.ErrNoRows) {
			return t.finishScan(ctx, j)
		}
		if err != nil {
			return err
		}
		if conflict == "folder" {
			f.exist = &exist
		}
		nodes, err := t.children(ctx, src, f.ref)
		if err != nil {
			return err
		}
		if err = t.place(ctx, j, src, dst, f, nodes, &items); err != nil {
			return err
		}
	}
}

func (t *transferCenter) children(ctx context.Context, ep transferEndpoint, folder transferRef) ([]transferNode, error) {
	var out []transferNode
	for cursor := ""; ; {
		page, err := t.engine.List(ctx, ep, folder, cursor)
		if err != nil {
			return nil, err
		}
		out = append(out, page.Items...)
		if page.Next == "" {
			return out, nil
		}
		if page.Next == cursor || len(out) > transferMaxItems {
			return nil, connectors.ErrTransferLimit
		}
		cursor = page.Next
	}
}

type transferPlaced struct {
	transferNode
	conflict, action, target string
	exist                    transferRef
	sharedWith               string // the audience Force Move would cut off
}

// place compares nodes with the destination and stores them below f.
func (t *transferCenter) place(ctx context.Context, j *TransferJob, src, dst transferEndpoint, f transferFolder, nodes []transferNode, items *int) error {
	if *items += len(nodes); *items > transferMaxItems || f.depth >= transferMaxDepth {
		return connectors.ErrTransferLimit
	}
	var existing []transferNode
	if f.exist != nil && len(nodes) > 0 {
		var err error
		if existing, err = t.children(ctx, dst, *f.exist); err != nil {
			return err
		}
	}
	plan := planTransfer(nodes, existing, j.FileConflict, j.FolderConflict)
	for i := range plan {
		p := &plan[i]
		if p.Unsupported == "" && j.move() && p.MoveBlocked != "" {
			if p.MoveBlocked == "shared" && f.exist != nil {
				err := t.engine.CheckMove(ctx, transferFile{Source: src, Dest: dst, Node: p.transferNode, Parent: *f.exist, Name: p.Name, Move: true})
				if err == nil {
					continue
				}
				if _, final := transferReason(err); !final {
					return err
				}
			}
			if p.MoveBlocked == "shared" && !p.Folder && p.Audience != "" {
				p.sharedWith = p.Audience
				if j.ForceMove {
					continue
				}
			}
			p.Unsupported = p.MoveBlocked
		}
	}
	tx, err := t.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if err = holdTransfer(ctx, tx, j); err != nil {
		return err
	}
	if f.id != 0 {
		if _, err = tx.ExecContext(ctx, `UPDATE storage_transfer_items SET scanned=true WHERE id=$1`, f.id); err != nil {
			return err
		}
	} else if !j.auto {
		if _, err = tx.ExecContext(ctx, `UPDATE storage_transfer_jobs SET auto_approve=false WHERE id=$1`, j.ID); err != nil {
			return err
		}
	}
	insert, err := tx.PrepareContext(ctx, `INSERT INTO storage_transfer_items(job_id,parent_id,depth,path,source_id,source_key,name,folder,size,version,checksum,modified_at,unsupported,conflict,exist_id,exist_key,action,target_name,shared_with)
 VALUES($1,NULLIF($2,0::bigint),$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19) ON CONFLICT (job_id,source_id,source_key) DO NOTHING`)
	if err != nil {
		return err
	}
	defer insert.Close()
	for _, p := range plan {
		full := p.Name
		if f.path != "" {
			full = f.path + "/" + p.Name
		}
		if _, err = insert.ExecContext(ctx, j.ID, f.id, f.depth+1, full, p.Ref.ID, p.Ref.Key, p.Name, p.Folder, p.Size, p.Version, p.Checksum,
			sql.NullTime{Time: p.ModifiedAt, Valid: !p.ModifiedAt.IsZero()}, p.Unsupported, p.conflict, p.exist.ID, p.exist.Key, p.action, p.target, p.sharedWith); err != nil {
			return err
		}
	}
	return tx.Commit()
}

// planTransfer finds name conflicts with the destination and between the
// nodes themselves, and suggests a free name for each.
func planTransfer(nodes, existing []transferNode, files, folders string) []transferPlaced {
	taken := map[string]int{} // index into existing + 1, or -1 for a planned name
	for i, e := range existing {
		// Google allows equal names. Two folders of one name cannot be merged into.
		if at := taken[e.Name]; at != 0 {
			taken[e.Name] = -2
			continue
		}
		taken[e.Name] = i + 1
	}
	used := map[string]bool{}
	for _, n := range nodes {
		used[n.Name] = true
	}
	out := make([]transferPlaced, 0, len(nodes))
	for _, n := range nodes {
		p := transferPlaced{transferNode: n, action: "copy", target: n.Name}
		if n.Unsupported != "" {
			out = append(out, p)
			continue
		}
		at := taken[n.Name]
		switch {
		case at == 0:
			taken[n.Name] = -1
			out = append(out, p)
			continue
		case at == -1:
			p.conflict = "duplicate"
		case at == -2 || existing[at-1].Folder != n.Folder:
			p.conflict = "type"
			if at == -2 && !n.Folder {
				p.conflict = "file"
			}
		case n.Folder:
			p.conflict, p.exist = "folder", existing[at-1].Ref
			taken[n.Name] = -1 // a second source folder of this name is a duplicate
		default:
			p.conflict = "file"
		}
		p.action = files
		if n.Folder {
			p.action = folders
			if folders == "merge" && p.conflict != "folder" {
				p.action = "ask"
			}
		}
		for i := 1; ; i++ {
			p.target = transferName(n.Name, i, n.Folder)
			if taken[p.target] == 0 && !used[p.target] {
				taken[p.target] = -1
				break
			}
		}
		out = append(out, p)
	}
	return out
}

func transferName(name string, n int, folder bool) string {
	ext := path.Ext(name)
	if folder || ext == name {
		ext = ""
	}
	return fmt.Sprintf("%s (%d)%s", strings.TrimSuffix(name, ext), n, ext)
}

// holdTransfer locks the job and proves that this worker may still change it.
func holdTransfer(ctx context.Context, tx *sql.Tx, j *TransferJob) error {
	var ok bool
	err := tx.QueryRowContext(ctx, `SELECT status=$3 FROM storage_transfer_jobs WHERE id=$1 AND lease=$2 AND lease_until>now() FOR UPDATE`, j.ID, j.lease, j.Status).Scan(&ok)
	if errors.Is(err, sql.ErrNoRows) || err == nil && !ok {
		return errTransferStopped
	}
	return err
}

func (t *transferCenter) finishScan(ctx context.Context, j *TransferJob) error {
	tx, err := t.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if err = holdTransfer(ctx, tx, j); err != nil {
		return err
	}
	if err = settleTransferPlan(ctx, tx, j.ID); err != nil {
		return err
	}
	now, err := scanTransferJob(tx.QueryRowContext(ctx, transferJobSelect+"WHERE j.id=$1", j.ID))
	if err != nil {
		return err
	}
	start := now.auto && now.user.Valid && now.Conflicts == 0 && now.Unsupported == 0 && now.FilesTotal+now.FoldersTotal > 0 && now.BytesTotal <= now.maxBytes
	reason := ""
	if now.Origin == "balance" && !start {
		reason = "check_plan"
	}
	if _, err = tx.ExecContext(ctx, `UPDATE storage_transfer_jobs SET plan=abs(plan)+1,status=CASE WHEN $2 THEN 'queued' ELSE 'review' END,
 approved_by=CASE WHEN $2 THEN user_id END,auto_approve=false,reason=$3,attempts=0,updated_at=now() WHERE id=$1`, j.ID, start, reason); err != nil {
		return err
	}
	return tx.Commit()
}
