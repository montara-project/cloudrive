package handlers

import (
	"slices"
	"strings"
	"time"

	"cloudrive/api/internal/dtos"
	"cloudrive/api/internal/lib/apperr"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

const transferCompareMax = 2000

type transferNodeView struct {
	ID          string     `json:"id"`
	Key         string     `json:"key"`
	Name        string     `json:"name"`
	Folder      bool       `json:"folder"`
	Size        *int64     `json:"size"`
	ModifiedAt  *time.Time `json:"modified_at"`
	Shared      bool       `json:"shared"`
	Unsupported string     `json:"unsupported"`
	MoveBlocked string     `json:"move_blocked"`
}

func viewTransferNode(n transferNode) *transferNodeView {
	v := &transferNodeView{ID: n.Ref.ID, Key: n.Ref.Key, Name: n.Name, Folder: n.Folder, Shared: n.Shared, Unsupported: n.Unsupported, MoveBlocked: n.MoveBlocked}
	if !n.Folder && n.Size >= 0 {
		v.Size = &n.Size
	}
	if !n.ModifiedAt.IsZero() {
		v.ModifiedAt = &n.ModifiedAt
	}
	return v
}

func (t transferCall) open(p transferPlace) (transferEndpoint, transferNode, error) {
	if !p.valid() {
		return transferEndpoint{}, transferNode{}, apperr.New(apperr.KindBadRequest, "Invalid folder")
	}
	ep, err := t.target(t.ctx, t.ws, t.user, p, uuid.Nil)
	if err != nil {
		return ep, transferNode{}, transferHTTPError(err)
	}
	folder, err := t.engine.Stat(t.ctx, ep, transferRef{p.ID, p.Key})
	if err != nil {
		return ep, folder, transferHTTPError(err)
	}
	if !folder.Folder {
		return ep, folder, apperr.New(apperr.KindBadRequest, "This is not a folder")
	}
	return ep, folder, nil
}

func browseTransfer(c fiber.Ctx, t transferCall) error {
	p := transferPlace{ID: c.Query("id"), Key: c.Query("key")}
	for name, id := range map[string]*uuid.UUID{"account_id": &p.Account, "virtual_pool_id": &p.VirtualPool, "shared_pool_id": &p.SharedPool} {
		raw := c.Query(name)
		if raw == "" {
			continue
		}
		var err error
		if *id, err = uuid.Parse(raw); err != nil {
			return apperr.New(apperr.KindBadRequest, "Invalid account or pool")
		}
	}
	cursor := c.Query("cursor")
	if len(cursor) > 4096 {
		return apperr.New(apperr.KindBadRequest, "Invalid cursor")
	}
	ep, folder, err := t.open(p)
	if err != nil {
		return err
	}
	page, err := t.engine.List(t.ctx, ep, folder.Ref, cursor)
	if err != nil {
		return transferHTTPError(err)
	}
	items := make([]*transferNodeView, 0, len(page.Items))
	for _, n := range page.Items {
		items = append(items, viewTransferNode(n))
	}
	return dtos.OK(c, fiber.Map{"folder": viewTransferNode(folder), "items": items, "next": page.Next})
}

type transferDiff struct {
	Name   string            `json:"name"`
	Folder bool              `json:"folder"`
	Status string            `json:"status"`
	Left   *transferNodeView `json:"left"`
	Right  *transferNodeView `json:"right"`
}

func compareTransfer(c fiber.Ctx, t transferCall) error {
	var in struct{ Left, Right transferPlace }
	if err := transferBody(c, 8192, &in); err != nil {
		return err
	}
	truncated := false
	list := func(p transferPlace) ([]transferNode, error) {
		ep, folder, err := t.open(p)
		if err != nil {
			return nil, err
		}
		var out []transferNode
		for cursor := ""; ; {
			page, err := t.engine.List(t.ctx, ep, folder.Ref, cursor)
			if err != nil {
				return nil, transferHTTPError(err)
			}
			out = append(out, page.Items...)
			if page.Next == "" || page.Next == cursor {
				return out, nil
			}
			if len(out) >= transferCompareMax {
				truncated = true
				return out, nil
			}
			cursor = page.Next
		}
	}
	left, err := list(in.Left)
	if err != nil {
		return err
	}
	right, err := list(in.Right)
	if err != nil {
		return err
	}
	return dtos.OK(c, fiber.Map{"entries": diffTransfers(left, right, truncated, t.engine.Compare), "truncated": truncated})
}

// diffTransfers pairs entries by name and kind. Folders are paired but not
// opened, and a name that occurs twice cannot be paired: both are unknown.
func diffTransfers(left, right []transferNode, partial bool, compare func(a, b transferNode) string) []transferDiff {
	type name struct {
		name   string
		folder bool
	}
	sides := map[name]*[2][]transferNode{}
	for side, nodes := range [][]transferNode{left, right} {
		for _, n := range nodes {
			k := name{n.Name, n.Folder}
			if sides[k] == nil {
				sides[k] = &[2][]transferNode{}
			}
			sides[k][side] = append(sides[k][side], n)
		}
	}
	out := []transferDiff{}
	for k, s := range sides {
		for i := range max(len(s[0]), len(s[1])) {
			d := transferDiff{Name: k.name, Folder: k.folder, Status: "unknown"}
			if i < len(s[0]) {
				d.Left = viewTransferNode(s[0][i])
			}
			if i < len(s[1]) {
				d.Right = viewTransferNode(s[1][i])
			}
			switch {
			case partial && (len(s[0]) == 0 || len(s[1]) == 0): // the other side was not read to its end
			case len(s[1]) == 0:
				d.Status = "left_only"
			case len(s[0]) == 0:
				d.Status = "right_only"
			case !k.folder && len(s[0]) == 1 && len(s[1]) == 1:
				d.Status = compare(s[0][0], s[1][0])
			}
			out = append(out, d)
		}
	}
	slices.SortFunc(out, func(a, b transferDiff) int {
		if a.Folder != b.Folder {
			if a.Folder {
				return -1
			}
			return 1
		}
		return strings.Compare(a.Name, b.Name)
	})
	return out
}
