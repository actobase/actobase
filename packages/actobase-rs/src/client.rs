use crate::error::{ActobaseError, Result};
use crate::wire::WireBatch;
use std::io::{Read, Write};
use std::net::{IpAddr, TcpStream, ToSocketAddrs};
use std::time::Duration;

const MAX_RESPONSE_BODY: usize = 64 * 1024 * 1024;
const MAX_AUTO_IMPORT_BYTES: usize = 256 * 1024;
const MAX_HEADERS_BYTES: usize = 64 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ImportFormat {
    Csv,
    Ndjson,
    Json,
}

impl ImportFormat {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Csv => "csv",
            Self::Ndjson => "ndjson",
            Self::Json => "json",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ImportMode {
    Merge,
    Replace,
}

impl ImportMode {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Merge => "merge",
            Self::Replace => "replace",
        }
    }
}

#[derive(Debug, Clone)]
pub struct ClientConfig {
    pub api_url: String,
    pub api_key: String,
    pub project_id: String,
    pub timeout: Duration,
}

impl ClientConfig {
    pub fn new(api_url: impl Into<String>, api_key: impl Into<String>, project_id: impl Into<String>) -> Self {
        Self {
            api_url: api_url.into(),
            api_key: api_key.into(),
            project_id: project_id.into(),
            timeout: Duration::from_secs(15),
        }
    }
}

#[derive(Debug, Clone)]
pub struct HttpResponse {
    pub status: u16,
    pub content_type: String,
    pub body: Vec<u8>,
}

#[derive(Debug, Clone)]
struct ParsedUrl {
    scheme: String,
    host: String,
    port: u16,
    base_path: String,
}

fn is_loopback_host(host: &str) -> bool {
    let h = host.trim_matches(|c| c == '[' || c == ']');
    if h.eq_ignore_ascii_case("localhost") {
        return true;
    }
    h.parse::<IpAddr>().is_ok_and(|ip| ip.is_loopback())
}

fn validate_header_value(name: &str, value: &str) -> Result<()> {
    if value.bytes().any(|b| b == b'\r' || b == b'\n' || b == 0) {
        return Err(ActobaseError::Security(format!(
            "control character rejected in header '{name}'"
        )));
    }
    Ok(())
}

fn validate_project_id(pid: &str) -> Result<()> {
    if pid.is_empty() || pid.len() > 128 {
        return Err(ActobaseError::InvalidInput("invalid project_id length".into()));
    }
    if pid.contains("..")
        || !pid
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_' || b == b'.')
    {
        return Err(ActobaseError::InvalidInput(
            "project_id contains disallowed characters".into(),
        ));
    }
    Ok(())
}

fn parse_url(raw: &str) -> Result<ParsedUrl> {
    let raw = raw.trim().trim_end_matches('/');
    let (scheme, rest) = if let Some(s) = raw.strip_prefix("https://") {
        ("https".to_string(), s)
    } else if let Some(s) = raw.strip_prefix("http://") {
        ("http".to_string(), s)
    } else {
        return Err(ActobaseError::InvalidInput(
            "URL must start with http:// or https://".into(),
        ));
    };

    let (authority, base_path) = match rest.find('/') {
        Some(idx) => (&rest[..idx], rest[idx..].to_string()),
        None => (rest, String::new()),
    };
    if authority.is_empty() || authority.contains('@') {
        return Err(ActobaseError::Security("invalid URL authority".into()));
    }

    let (host, port) = if authority.starts_with('[') {
        let end = authority
            .find(']')
            .ok_or_else(|| ActobaseError::InvalidInput("unclosed IPv6 host".into()))?;
        let h = &authority[..=end];
        let tail = &authority[end + 1..];
        let p = if tail.is_empty() {
            if scheme == "https" { 443 } else { 80 }
        } else if let Some(ps) = tail.strip_prefix(':') {
            ps.parse::<u16>()
                .map_err(|_| ActobaseError::InvalidInput("invalid port".into()))?
        } else {
            return Err(ActobaseError::InvalidInput("malformed host:port".into()));
        };
        (h.to_string(), p)
    } else if let Some(idx) = authority.rfind(':') {
        let h = &authority[..idx];
        let ps = &authority[idx + 1..];
        let p = ps
            .parse::<u16>()
            .map_err(|_| ActobaseError::InvalidInput("invalid port".into()))?;
        (h.to_string(), p)
    } else {
        (
            authority.to_string(),
            if scheme == "https" { 443 } else { 80 },
        )
    };

    if host.is_empty() {
        return Err(ActobaseError::InvalidInput("empty URL host".into()));
    }
    if scheme == "http" && !is_loopback_host(&host) {
        return Err(ActobaseError::Security(
            "plaintext http:// is restricted to loopback hosts; use https://".into(),
        ));
    }

    Ok(ParsedUrl {
        scheme,
        host,
        port,
        base_path,
    })
}

fn json_escape(s: &str) -> String {
    let mut out = String::with_capacity(s.len() + 2);
    out.push('"');
    for ch in s.chars() {
        match ch {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c if (c as u32) < 0x20 => out.push_str(&format!("\\u{:04x}", c as u32)),
            c => out.push(c),
        }
    }
    out.push('"');
    out
}

fn decode_chunked(mut data: &[u8]) -> Result<Vec<u8>> {
    let mut out = Vec::new();
    loop {
        let eol = data
            .windows(2)
            .position(|w| w == b"\r\n")
            .ok_or_else(|| ActobaseError::WireFormat("incomplete chunk size line".into()))?;
        let line = std::str::from_utf8(&data[..eol])
            .map_err(|_| ActobaseError::WireFormat("non-UTF8 chunk size".into()))?;
        let hex = line.split(';').next().unwrap_or("").trim();
        let sz = usize::from_str_radix(hex, 16)
            .map_err(|_| ActobaseError::WireFormat("invalid chunk size".into()))?;
        data = &data[eol + 2..];
        if sz == 0 {
            if !data.starts_with(b"\r\n") {
                return Err(ActobaseError::WireFormat("missing final chunk CRLF".into()));
            }
            return Ok(out);
        }
        if out.len().saturating_add(sz) > MAX_RESPONSE_BODY {
            return Err(ActobaseError::Security("response body exceeds 64 MiB limit".into()));
        }
        if data.len() < sz + 2 || &data[sz..sz + 2] != b"\r\n" {
            return Err(ActobaseError::WireFormat("truncated chunk body".into()));
        }
        out.extend_from_slice(&data[..sz]);
        data = &data[sz + 2..];
    }
}

/// Zero-dependency Actobase client supporting loopback HTTP/1.1 directly.
/// TLS termination for remote `https://` endpoints can be routed through a local
/// proxy or handled by the native CLI binary.
#[derive(Debug, Clone)]
pub struct ActobaseClient {
    base: ParsedUrl,
    api_url: String,
    api_key: String,
    project_id: String,
    timeout: Duration,
}

impl ActobaseClient {
    pub fn new(config: ClientConfig) -> Result<Self> {
        let base = parse_url(&config.api_url)?;
        validate_header_value("Authorization", &config.api_key)?;
        if !config.project_id.is_empty() {
            validate_project_id(&config.project_id)?;
        }
        Ok(Self {
            api_url: config.api_url.trim().trim_end_matches('/').to_string(),
            base,
            api_key: config.api_key,
            project_id: config.project_id,
            timeout: config.timeout,
        })
    }

    pub fn console_url(&self) -> Result<String> {
        validate_project_id(&self.project_id)?;
        Ok(format!("{}/console/{}", self.api_url, self.project_id))
    }

    pub fn request(
        &self,
        method: &str,
        path: &str,
        accept: &str,
        content_type: Option<&str>,
        body: &[u8],
    ) -> Result<HttpResponse> {
        if self.base.scheme == "https" {
            return Err(ActobaseError::InvalidInput(
                "direct TLS requires an external TLS feature; use loopback http:// or the native actobase CLI".into(),
            ));
        }
        if !path.starts_with('/') || path.bytes().any(|b| b == b'\r' || b == b'\n' || b == 0) {
            return Err(ActobaseError::Security("invalid request path".into()));
        }
        validate_header_value("Accept", accept)?;
        if let Some(ct) = content_type {
            validate_header_value("Content-Type", ct)?;
        }

        let clean_host = self.base.host.trim_matches(|c| c == '[' || c == ']');
        let mut addrs = (clean_host, self.base.port).to_socket_addrs()?;
        let addr = addrs
            .next()
            .ok_or_else(|| ActobaseError::Io("unable to resolve host".into()))?;
        let mut stream = TcpStream::connect_timeout(&addr, self.timeout)?;
        stream.set_read_timeout(Some(self.timeout))?;
        stream.set_write_timeout(Some(self.timeout))?;

        let full_path = format!("{}{}", self.base.base_path, path);
        let mut req = format!(
            "{method} {full_path} HTTP/1.1\r\nHost: {}:{}\r\nAccept: {accept}\r\nConnection: close\r\n",
            self.base.host, self.base.port
        );
        if !self.api_key.is_empty() {
            req.push_str(&format!("Authorization: Bearer {}\r\n", self.api_key));
        }
        if let Some(ct) = content_type {
            req.push_str(&format!("Content-Type: {ct}\r\n"));
        }
        if !body.is_empty() || method == "POST" {
            req.push_str(&format!("Content-Length: {}\r\n", body.len()));
        }
        req.push_str("\r\n");

        stream.write_all(req.as_bytes())?;
        if !body.is_empty() {
            stream.write_all(body)?;
        }
        stream.flush()?;

        let mut raw = Vec::new();
        let mut limited = stream.take((MAX_RESPONSE_BODY + MAX_HEADERS_BYTES) as u64 + 1);
        limited.read_to_end(&mut raw)?;
        if raw.len() > MAX_RESPONSE_BODY + MAX_HEADERS_BYTES {
            return Err(ActobaseError::Security("response exceeded max limit".into()));
        }

        let sep = raw
            .windows(4)
            .position(|w| w == b"\r\n\r\n")
            .ok_or_else(|| ActobaseError::WireFormat("missing HTTP header terminator".into()))?;
        let hdr_text = std::str::from_utf8(&raw[..sep])
            .map_err(|_| ActobaseError::WireFormat("non-UTF8 HTTP headers".into()))?;
        let mut lines = hdr_text.split("\r\n");
        let status_line = lines
            .next()
            .ok_or_else(|| ActobaseError::WireFormat("empty HTTP status line".into()))?;
        let status = status_line
            .split_whitespace()
            .nth(1)
            .and_then(|s| s.parse::<u16>().ok())
            .ok_or_else(|| ActobaseError::WireFormat("invalid HTTP status code".into()))?;

        let mut content_length: Option<usize> = None;
        let mut is_chunked = false;
        let mut content_type_out = String::new();
        for line in lines {
            if line.contains('\0') {
                return Err(ActobaseError::Security("NUL byte in HTTP header".into()));
            }
            let (k, v) = line
                .split_once(':')
                .ok_or_else(|| ActobaseError::WireFormat("HTTP header missing colon".into()))?;
            let kl = k.trim().to_ascii_lowercase();
            let vt = v.trim();
            match kl.as_str() {
                "content-length" => {
                    if content_length.is_some() {
                        return Err(ActobaseError::Security("duplicate Content-Length".into()));
                    }
                    let cl = vt
                        .parse::<usize>()
                        .map_err(|_| ActobaseError::WireFormat("bad Content-Length".into()))?;
                    if cl > MAX_RESPONSE_BODY {
                        return Err(ActobaseError::Security("Content-Length exceeds 64 MiB".into()));
                    }
                    content_length = Some(cl);
                }
                "transfer-encoding" => {
                    if is_chunked {
                        return Err(ActobaseError::Security("duplicate Transfer-Encoding".into()));
                    }
                    if !vt.eq_ignore_ascii_case("chunked") {
                        return Err(ActobaseError::Security("unsupported Transfer-Encoding".into()));
                    }
                    is_chunked = true;
                }
                "content-type" => {
                    content_type_out = vt.to_string();
                }
                _ => {}
            }
        }
        if is_chunked && content_length.is_some() {
            return Err(ActobaseError::Security(
                "ambiguous Content-Length and Transfer-Encoding".into(),
            ));
        }

        let body_raw = &raw[sep + 4..];
        let body = if is_chunked {
            decode_chunked(body_raw)?
        } else if let Some(cl) = content_length {
            if body_raw.len() < cl {
                return Err(ActobaseError::WireFormat("truncated HTTP body".into()));
            }
            body_raw[..cl].to_vec()
        } else {
            body_raw.to_vec()
        };

        Ok(HttpResponse {
            status,
            content_type: content_type_out,
            body,
        })
    }

    pub fn query_wire(&self, sql: &str) -> Result<WireBatch> {
        let payload = format!("{{\"sql\":{}}}", json_escape(sql));
        let resp = self.request(
            "POST",
            "/v1/query",
            "application/vnd.actobase.wire+binary",
            Some("application/json"),
            payload.as_bytes(),
        )?;
        if resp.status >= 400 {
            return Err(ActobaseError::Http {
                status: resp.status,
                message: String::from_utf8_lossy(&resp.body).into_owned(),
            });
        }
        WireBatch::from_bytes(resp.body)
    }

    pub fn auto_import(
        &self,
        table: &str,
        format: ImportFormat,
        mode: ImportMode,
        data: &str,
    ) -> Result<HttpResponse> {
        validate_project_id(&self.project_id)?;
        let payload = format!(
            "{{\"format\":{},\"mode\":{},\"table\":{},\"data\":{}}}",
            json_escape(format.as_str()),
            json_escape(mode.as_str()),
            json_escape(table),
            json_escape(data)
        );
        if payload.len() > MAX_AUTO_IMPORT_BYTES {
            return Err(ActobaseError::InvalidInput(
                "auto-import payload exceeds 256 KiB limit".into(),
            ));
        }
        let path = format!("/console/api/{}/auto-import", self.project_id);
        let resp = self.request(
            "POST",
            &path,
            "application/json",
            Some("application/json"),
            payload.as_bytes(),
        )?;
        if resp.status >= 400 {
            return Err(ActobaseError::Http {
                status: resp.status,
                message: String::from_utf8_lossy(&resp.body).into_owned(),
            });
        }
        Ok(resp)
    }
}
