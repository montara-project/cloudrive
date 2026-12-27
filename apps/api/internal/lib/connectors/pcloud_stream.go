package connectors

import (
	"io"
	"net/http"
	"time"
)

const pcMaxResponse = 16 << 20

func pcTransportWithTimeout() *http.Transport {
	t := http.DefaultTransport.(*http.Transport).Clone()
	t.ResponseHeaderTimeout = 30 * time.Second
	return t
}

type idleBody struct {
	io.ReadCloser
	idle time.Duration
}

func (b idleBody) Read(p []byte) (int, error) {
	timer := time.AfterFunc(b.idle, func() { b.Close() })
	defer timer.Stop()
	return b.ReadCloser.Read(p)
}
func (c *pcloudConnector) fetch(req *http.Request, idle time.Duration) (*http.Response, error) {
	client := *c.client
	client.Timeout = 0
	res, err := client.Do(req)
	if err == nil {
		res.Body = idleBody{res.Body, idle}
	}
	return res, err
}
