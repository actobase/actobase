package actobase

import (
	"bytes"
	"crypto/tls"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"strings"
	"time"
)

const (
	maxResponseBody     = 64 * 1024 * 1024
	maxAutoImportBytes  = 256 * 1024
	maxProjectIDLen     = 128
)

// ImportFormat selects the payload format for auto-import.
type ImportFormat string

const (
	FormatCSV    ImportFormat = "csv"
	FormatNDJSON ImportFormat = "ndjson"
	FormatJSON   ImportFormat = "json"
)

// ImportMode selects merge vs replace semantics.
type ImportMode string

const (
	ModeMerge   ImportMode = "merge"
	ModeReplace ImportMode = "replace"
)

// ClientConfig configures an Actobase Go Client.
type ClientConfig struct {
	APIURL    string
	APIKey    string
	ProjectID string
	Timeout   time.Duration
	TLSConfig *tls.Config
}

// Client is a zero-dependency HTTP/TLS 1.3 Actobase client.
type Client struct {
	apiURL     string
	apiKey     string
	projectID  string
	httpClient *http.Client
}

func isLoopbackHost(host string) bool {
	h := strings.Trim(host, "[]")
	if strings.EqualFold(h, "localhost") {
		return true
	}
	ip := net.ParseIP(h)
	return ip != nil && ip.IsLoopback()
}

func validateProjectID(pid string) error {
	if len(pid) == 0 || len(pid) > maxProjectIDLen || strings.Contains(pid, "..") {
		return errors.New("invalid project_id")
	}
	for i := 0; i < len(pid); i++ {
		c := pid[i]
		ok := (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') ||
			(c >= '0' && c <= '9') || c == '-' || c == '_' || c == '.'
		if !ok {
			return errors.New("project_id contains disallowed characters")
		}
	}
	return nil
}

func validateHeader(val string) error {
	if strings.ContainsAny(val, "\r\n\x00") {
		return errors.New("control character rejected in header")
	}
	return nil
}

// NewClient constructs a hardened Client (TLS 1.3 minimum, loopback-only plain HTTP).
func NewClient(cfg ClientConfig) (*Client, error) {
	u, err := url.Parse(strings.TrimRight(strings.TrimSpace(cfg.APIURL), "/"))
	if err != nil {
		return nil, err
	}
	if u.Scheme != "https" && u.Scheme != "http" {
		return nil, errors.New("APIURL must use https:// or loopback http://")
	}
	if u.Host == "" || u.User != nil {
		return nil, errors.New("invalid URL authority")
	}
	if u.Scheme == "http" && !isLoopbackHost(u.Hostname()) {
		return nil, errors.New("plaintext http:// is restricted to loopback hosts")
	}
	if err := validateHeader(cfg.APIKey); err != nil {
		return nil, err
	}
	if cfg.ProjectID != "" {
		if err := validateProjectID(cfg.ProjectID); err != nil {
			return nil, err
		}
	}
	timeout := cfg.Timeout
	if timeout <= 0 {
		timeout = 15 * time.Second
	}
	tlsCfg := cfg.TLSConfig
	if tlsCfg == nil {
		tlsCfg = &tls.Config{MinVersion: tls.VersionTLS13}
	} else {
		tlsCfg = tlsCfg.Clone()
		if tlsCfg.MinVersion < tls.VersionTLS13 {
			tlsCfg.MinVersion = tls.VersionTLS13
		}
	}
	tr := &http.Transport{
		TLSClientConfig: tlsCfg,
	}
	return &Client{
		apiURL:     u.String(),
		apiKey:     cfg.APIKey,
		projectID:  cfg.ProjectID,
		httpClient: &http.Client{Timeout: timeout, Transport: tr},
	}, nil
}

// ConsoleURL returns the project console URL.
func (c *Client) ConsoleURL() (string, error) {
	if err := validateProjectID(c.projectID); err != nil {
		return "", err
	}
	return fmt.Sprintf("%s/console/%s", c.apiURL, c.projectID), nil
}

func (c *Client) do(method, path, accept, contentType string, body []byte) (int, []byte, error) {
	if !strings.HasPrefix(path, "/") || strings.ContainsAny(path, "\r\n\x00") {
		return 0, nil, errors.New("invalid request path")
	}
	req, err := http.NewRequest(method, c.apiURL+path, bytes.NewReader(body))
	if err != nil {
		return 0, nil, err
	}
	if accept != "" {
		req.Header.Set("Accept", accept)
	}
	if contentType != "" {
		req.Header.Set("Content-Type", contentType)
	}
	if c.apiKey != "" {
		req.Header.Set("Authorization", "Bearer "+c.apiKey)
	}
	resp, err := c.httpClient.Do(req)
	if err != nil {
		return 0, nil, err
	}
	defer resp.Body.Close()

	limited := io.LimitReader(resp.Body, maxResponseBody+1)
	data, err := io.ReadAll(limited)
	if err != nil {
		return 0, nil, err
	}
	if len(data) > maxResponseBody {
		return 0, nil, errors.New("response body exceeds 64 MiB limit")
	}
	return resp.StatusCode, data, nil
}

// QueryWire executes SQL and decodes the returned ACTOWIRE v1 columnar batch.
func (c *Client) QueryWire(sql string) (*WireBatch, error) {
	payload, err := json.Marshal(map[string]string{"sql": sql})
	if err != nil {
		return nil, err
	}
	status, body, err := c.do("POST", "/v1/query", "application/vnd.actobase.wire+binary", "application/json", payload)
	if err != nil {
		return nil, err
	}
	if status >= 400 {
		return nil, fmt.Errorf("http %d: %s", status, string(body))
	}
	return DecodeColumnar(body)
}

// AutoImport posts CSV/NDJSON/JSON data to /console/api/<pid>/auto-import (256 KiB cap).
func (c *Client) AutoImport(table string, format ImportFormat, mode ImportMode, data string) ([]byte, error) {
	if err := validateProjectID(c.projectID); err != nil {
		return nil, err
	}
	if format != FormatCSV && format != FormatNDJSON && format != FormatJSON {
		return nil, errors.New("invalid import format")
	}
	if mode != ModeMerge && mode != ModeReplace {
		return nil, errors.New("invalid import mode")
	}
	payload, err := json.Marshal(map[string]string{
		"format": string(format),
		"mode":   string(mode),
		"table":  table,
		"data":   data,
	})
	if err != nil {
		return nil, err
	}
	if len(payload) > maxAutoImportBytes {
		return nil, errors.New("auto-import payload exceeds 256 KiB limit")
	}
	path := fmt.Sprintf("/console/api/%s/auto-import", c.projectID)
	status, body, err := c.do("POST", path, "application/json", "application/json", payload)
	if err != nil {
		return nil, err
	}
	if status >= 400 {
		return nil, fmt.Errorf("http %d: %s", status, string(body))
	}
	return body, nil
}
