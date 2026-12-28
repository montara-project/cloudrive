package handlers

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"cloudrive/api/internal/lib/connectors"
	"github.com/gofiber/fiber/v3"
	"github.com/google/uuid"
)

const balanceMiB = int64(1) << 20

// balanceWorld is a fake Google plus fake capacity and transfer features.
type balanceWorld struct {
	*scaleFixture
	mu      sync.Mutex
	b       *balanceHandler
	users   map[uuid.UUID]string
	email   map[string]string
	quota   map[string]connectors.PoolQuota
	files   map[string]*connectors.BalanceFile
	grants  map[string]connectors.BalanceAccess // file/user
	folders map[string]bool                     // folder/user may add
	jobs    map[uuid.UUID]balanceBatch
	holds   map[uuid.UUID]int64
	writes  []string
	lose    error // returned by an ownership write after it was applied
	refuse  error // returned instead of applying it
	busy    error // returned by Submit after the job was stored
}

type balanceUser struct {
	w  *balanceWorld
	id string
}

func (u balanceUser) BalanceAccount(context.Context) (connectors.PoolIdentity, connectors.PoolQuota, error) {
	return connectors.PoolIdentity{PermissionID: u.id, Email: u.w.email[u.id]}, u.w.quota[u.id], nil
}

func (u balanceUser) BalanceFile(_ context.Context, id string) (connectors.BalanceFile, error) {
	u.w.mu.Lock()
	defer u.w.mu.Unlock()
	f := u.w.files[id]
	if f == nil || f.Owner != u.id && u.w.grants[id+"/"+u.id].Role == "" {
		return connectors.BalanceFile{}, connectors.ErrMissing
	}
	out := *f
	out.OwnedByMe = f.Owner == u.id
	return out, nil
}

func (u balanceUser) BalanceFolder(_ context.Context, id string) (bool, error) {
	return u.w.folders[id+"/"+u.id], nil
}

func (u balanceUser) BalanceAccess(_ context.Context, id, user string) (connectors.BalanceAccess, error) {
	u.w.mu.Lock()
	defer u.w.mu.Unlock()
	return u.w.grants[id+"/"+user], nil
}

func (u balanceUser) write(name string, apply func()) error {
	u.w.mu.Lock()
	defer u.w.mu.Unlock()
	u.w.writes = append(u.w.writes, name)
	if u.w.refuse != nil {
		return u.w.refuse
	}
	apply()
	return u.w.lose
}

func (u balanceUser) BalanceOffer(_ context.Context, f connectors.BalanceFile, to connectors.PoolIdentity, _ connectors.BalanceAccess, direct bool) error {
	return u.write("offer", func() {
		u.w.grants[f.ID+"/"+to.PermissionID] = connectors.BalanceAccess{Role: "writer", Pending: !direct}
		if direct {
			u.w.files[f.ID].Owner = to.PermissionID
			u.w.grants[f.ID+"/"+u.id] = connectors.BalanceAccess{Role: "writer"}
		}
	})
}

func (u balanceUser) BalanceAccept(_ context.Context, f connectors.BalanceFile, self string) error {
	return u.write("accept", func() {
		u.w.grants[f.ID+"/"+f.Owner] = connectors.BalanceAccess{Role: "writer"}
		u.w.grants[f.ID+"/"+self] = connectors.BalanceAccess{Role: "owner"}
		u.w.files[f.ID].Owner = self
	})
}

func (u balanceUser) BalanceWithdraw(_ context.Context, f connectors.BalanceFile, user, role string) error {
	return u.write("withdraw:"+role, func() { u.w.grants[f.ID+"/"+user] = connectors.BalanceAccess{Role: role} })
}

func (w *balanceWorld) Room(_ context.Context, _, account uuid.UUID) (balanceRoom, error) {
	id := w.users[account]
	q := w.quota[id]
	return balanceRoom{Identity: id, Known: q.LimitKnown, Total: q.Total, Used: q.Usage, Available: max(q.Free-100*balanceMiB, 0)}, nil
}

func (w *balanceWorld) Hold(_ context.Context, id, _, account uuid.UUID, bytes int64) error {
	if room, _ := w.Room(context.Background(), uuid.Nil, account); room.Available < bytes {
		return errBalanceFull
	}
	w.holds[id] = bytes
	return nil
}

func (w *balanceWorld) Release(_ context.Context, id uuid.UUID, _ bool) error {
	delete(w.holds, id)
	return nil
}

func (w *balanceWorld) Version(_ context.Context, a poolAccount, id string) (string, string, int64, error) {
	f, err := balanceUser{w, w.users[a.ID]}.BalanceFile(context.Background(), id)
	return "v1", f.MD5, f.Size, err
}

func (w *balanceWorld) Submit(_ context.Context, j balanceBatch) (uuid.UUID, error) {
	w.mu.Lock()
	defer w.mu.Unlock()
	w.jobs[j.Key] = j
	return j.Key, w.busy
}

func setupBalance(t *testing.T) *balanceWorld {
	w := &balanceWorld{scaleFixture: setupScale(t), users: map[uuid.UUID]string{}, email: map[string]string{}, quota: map[string]connectors.PoolQuota{},
		files: map[string]*connectors.BalanceFile{}, grants: map[string]connectors.BalanceAccess{}, folders: map[string]bool{},
		jobs: map[uuid.UUID]balanceBatch{}, holds: map[uuid.UUID]int64{}}
	w.app.DB = w.db
	w.exec("UPDATE organization_members SET role='owner' WHERE organization_id=$1", w.org)
	w.b = &balanceHandler{pools: &poolHandler{app: w.app}, link: w, open: func(_ context.Context, a poolAccount) (connectors.GoogleBalanceSource, error) {
		return balanceUser{w, w.users[a.ID]}, nil
	}}
	w.b.register(w.api, func(c fiber.Ctx) error { return c.Next() })
	return w
}

func (w *balanceWorld) account(user string, used, total int64) uuid.UUID {
	id := uuid.New()
	w.exec(`INSERT INTO storage_accounts(id,organization_id,workspace_id,provider_id,owner_user_id,display_name,external_account_id,status)
 SELECT $1,$2,$3,id,$4,$5,$6,'active' FROM providers WHERE slug='google_drive'`, id, w.org, w.ws, w.uid, user, id.String())
	w.t.Cleanup(func() { w.exec("DELETE FROM storage_accounts WHERE id=$1", id) })
	w.exec(`INSERT INTO category_scans(account_id,revision,generation,indexed,failure,partial) VALUES($1,1,gen_random_uuid(),true,'',false)`, id)
	w.users[id], w.email[user] = user, user+"@gmail.com"
	w.quota[user] = known(total*balanceMiB, (total-used)*balanceMiB)
	return id
}

// file adds a file that is one year old and indexes it.
func (w *balanceWorld) file(account uuid.UUID, id string, size int64) *connectors.BalanceFile {
	f := &connectors.BalanceFile{ID: id, Name: id + ".bin", MimeType: "application/zip", MD5: "md5-" + id, ParentID: "folder", Owner: w.users[account],
		Size: size * balanceMiB, Quota: size * balanceMiB, ModifiedAt: time.Now().AddDate(-1, 0, 0), CanCopy: true, CanTrash: true, CanShare: true}
	w.files[id] = f
	entry, _ := json.Marshal(DriveEntry{Source: "my_drive", ID: id, Name: f.Name, Type: "file", Size: f.Size, LastModified: f.ModifiedAt})
	w.exec(`INSERT INTO category_files(account_id,object_key,generation,category,search_name,entry) VALUES($1,$2,gen_random_uuid(),'archive',$3,$4::jsonb)`,
		account, categoryObjectKey(id), f.Name, string(entry))
	return f
}

func (w *balanceWorld) call(method, path string, body any, status int, out any) string {
	w.t.Helper()
	raw, _ := json.Marshal(body)
	req := httptest.NewRequest(method, "/workspaces/"+w.ws.String()+"/manager/balance"+path, strings.NewReader(string(raw)))
	res, err := w.api.Test(req, fiber.TestConfig{Timeout: 20 * time.Second})
	if err != nil {
		w.t.Fatal(err)
	}
	defer res.Body.Close()
	answer, err := io.ReadAll(res.Body)
	if err != nil || res.StatusCode != status {
		w.t.Fatalf("%s %s got %d want %d: %s %v", method, path, res.StatusCode, status, answer, err)
	}
	if out != nil {
		if err := json.Unmarshal(answer, &struct{ Data any }{out}); err != nil {
			w.t.Fatal(err)
		}
	}
	return string(answer)
}

func (w *balanceWorld) proposal(account uuid.UUID) balanceProposal {
	w.t.Helper()
	var p balanceProposal
	w.call("POST", "/proposals", fiber.Map{"source_account_id": account}, 201, &p)
	return p
}

var errBalanceLost = errors.New("connection lost")
