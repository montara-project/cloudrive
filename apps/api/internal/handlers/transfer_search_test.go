package handlers

import "testing"

func TestTransferHistorySearch(t *testing.T) {
	f := setupTransfer(t)
	f.worker()
	id := f.m.add(f.src, "", "Data_2026.csv", "hello", false)
	j := f.wait(f.create(f.body("copy", id)).ID, "review")
	for q, want := range map[string]int{"DATA_20": 1, "DataX": 0, "%25": 0, "Data&status=failed": 0} {
		var result struct{ Jobs []TransferJob }
		f.http("GET", "?q="+q, nil, 200, &result)
		eq(t, q, len(result.Jobs), want)
		if want > 0 {
			eq(t, "matching job", result.Jobs[0].ID, j.ID)
			eq(t, "file name", result.Jobs[0].ItemName, "Data_2026.csv")
		}
	}
}
