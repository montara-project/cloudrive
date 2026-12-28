package handlers

import "time"

const (
	capacityTrendDays  = 30
	capacityTrendMin   = 7
	capacityTrendYears = 5
)

type capacitySample struct {
	Day        string    `json:"day"`
	MeasuredAt time.Time `json:"measured_at"`
	Total      *int64    `json:"total_bytes"`
	Used       int64     `json:"used_bytes"`
	Drive      *int64    `json:"drive_bytes"`
	Trash      *int64    `json:"trash_bytes"`
	Partial    bool      `json:"partial"`
}

type capacityForecast struct {
	State       string     `json:"state"`
	Days        int        `json:"days"` // daily samples behind the trend
	BytesPerDay *int64     `json:"bytes_per_day"`
	WarningAt   *time.Time `json:"warning_at"`
	CriticalAt  *time.Time `json:"critical_at"`
	ReserveAt   *time.Time `json:"reserve_at"`
	FullAt      *time.Time `json:"full_at"`
}

// forecastCapacity fits a least squares line through the daily samples,
// oldest first, and extends it from the newest one. A date stays empty when
// the level is already reached or lies more than five years ahead.
func forecastCapacity(samples []capacitySample, reserve int64, warning, critical int) capacityForecast {
	var trend []capacitySample
	for _, s := range samples {
		// An incomplete scan would look like a sudden change.
		if !s.Partial && s.MeasuredAt.After(samples[len(samples)-1].MeasuredAt.AddDate(0, 0, -capacityTrendDays)) {
			trend = append(trend, s)
		}
	}
	out := capacityForecast{State: "insufficient_data", Days: len(trend)}
	if len(trend) < capacityTrendMin {
		return out
	}
	last := trend[len(trend)-1]
	var sx, sy, sxx, sxy float64
	for _, s := range trend {
		x, y := s.MeasuredAt.Sub(last.MeasuredAt).Hours()/24, float64(s.Used-last.Used)
		sx, sy, sxx, sxy = sx+x, sy+y, sxx+x*x, sxy+x*y
	}
	n := float64(len(trend))
	slope := (n*sxy - sx*sy) / (n*sxx - sx*sx)
	perDay := int64(slope)
	out.BytesPerDay = &perDay
	switch {
	case perDay <= 0:
		out.State = "not_growing"
		return out
	case last.Total == nil:
		out.State = "no_limit"
		return out
	}
	out.State = "ok"
	total := float64(*last.Total)
	at := func(level float64) *time.Time {
		days := (level - float64(last.Used)) / slope
		if days <= 0 || days > capacityTrendYears*365 {
			return nil
		}
		t := last.MeasuredAt.Add(time.Duration(days * 24 * float64(time.Hour)))
		return &t
	}
	out.WarningAt, out.CriticalAt = at(total*float64(warning)/100), at(total*float64(critical)/100)
	out.ReserveAt, out.FullAt = at(total-float64(reserve)), at(total)
	return out
}
