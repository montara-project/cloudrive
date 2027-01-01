package s3gateway

import (
	"bytes"
	"encoding/xml"
	"errors"
	"io"
	"net/http"
	"strconv"

	"cloudrive/api/internal/lib/connectors"
)

const davNS = "DAV:"

type davEntry struct {
	name, href string
	folder     bool
	obj        connectors.Object
}

type davResponse struct {
	XMLName  xml.Name      `xml:"D:response"`
	Href     string        `xml:"D:href"`
	Propstat []davPropstat `xml:"D:propstat"`
}

type davPropstat struct {
	Props  []davProp `xml:"D:prop>any"`
	Status string    `xml:"D:status"`
}

type davProp struct {
	XMLName    xml.Name
	Value      string    `xml:",chardata"`
	Collection *struct{} `xml:"D:collection"`
}

type davError struct {
	XMLName xml.Name  `xml:"D:error"`
	NS      string    `xml:"xmlns:D,attr"`
	Finite  *struct{} `xml:"D:propfind-finite-depth"`
}

// davQuery is what a PROPFIND asks for. No names means every property.
type davQuery struct {
	names     []xml.Name
	namesOnly bool
}

func parsePropfind(body io.Reader) (q davQuery, err error) {
	raw, err := io.ReadAll(io.LimitReader(body, 64<<10))
	if err != nil || len(raw) == 0 {
		return q, err
	}
	var req struct {
		XMLName xml.Name  `xml:"DAV: propfind"`
		Names   *struct{} `xml:"DAV: propname"`
		Prop    struct {
			Items []struct{ XMLName xml.Name } `xml:",any"`
		} `xml:"DAV: prop"`
	}
	if err := xml.Unmarshal(raw, &req); err != nil {
		return q, err
	}
	if len(req.Prop.Items) > davMaxProps {
		return q, errors.New("too many properties")
	}
	q.namesOnly = req.Names != nil
	for _, item := range req.Prop.Items {
		q.names = append(q.names, item.XMLName)
	}
	return q, nil
}

// multistatus encodes one entry at a time, so that a large answer stops at the
// limit instead of being built first.
func multistatus(entries []davEntry, q davQuery, limit int) ([]byte, error) {
	var out bytes.Buffer
	out.WriteString(xml.Header + `<D:multistatus xmlns:D="` + davNS + `">`)
	enc := xml.NewEncoder(&out)
	for _, e := range entries {
		if err := enc.Encode(e.response(q)); err != nil {
			return nil, err
		}
		if out.Len() > limit {
			return nil, errDavTooLarge
		}
	}
	out.WriteString("</D:multistatus>")
	return out.Bytes(), nil
}

func (e davEntry) props() []davProp {
	prop := func(name, value string) davProp { return davProp{XMLName: xml.Name{Local: "D:" + name}, Value: value} }
	kind := prop("resourcetype", "")
	out := []davProp{prop("displayname", e.name)}
	if e.folder {
		kind.Collection = &struct{}{}
	} else {
		out = append(out, prop("getcontentlength", strconv.FormatInt(e.obj.Size, 10)))
		if e.obj.ETag != "" {
			out = append(out, prop("getetag", `"`+e.obj.ETag+`"`))
		}
		if e.obj.ContentType != "" {
			out = append(out, prop("getcontenttype", e.obj.ContentType))
		}
	}
	if !e.obj.LastModified.IsZero() {
		out = append(out, prop("getlastmodified", e.obj.LastModified.UTC().Format(http.TimeFormat)))
	}
	return append(out, kind)
}

func (e davEntry) response(q davQuery) davResponse {
	found, absent := e.props(), []davProp(nil)
	if q.namesOnly {
		for i := range found {
			found[i] = davProp{XMLName: found[i].XMLName}
		}
	} else if len(q.names) > 0 {
		known := map[string]davProp{}
		for _, p := range found {
			known[p.XMLName.Local] = p
		}
		found = nil
		for _, name := range q.names {
			if p, ok := known["D:"+name.Local]; ok && name.Space == davNS {
				found = append(found, p)
			} else {
				absent = append(absent, davProp{XMLName: name})
			}
		}
	}
	res := davResponse{Href: e.href}
	if len(found) > 0 {
		res.Propstat = append(res.Propstat, davPropstat{Props: found, Status: "HTTP/1.1 200 OK"})
	}
	if len(absent) > 0 {
		res.Propstat = append(res.Propstat, davPropstat{Props: absent, Status: "HTTP/1.1 404 Not Found"})
	}
	return res
}
