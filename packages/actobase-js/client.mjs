/**
 * Unified Actobase Cloud HTTP/HTTPS + local-first embedded WebAssembly client.
 */
import { decodeColumnar, encodeColumnar } from "./wire.mjs";

const MAX_RESPONSE_BYTES = 64 * 1024 * 1024;
const MAX_AUTO_IMPORT_BYTES = 256 * 1024;

function isLoopback(hostname) {
  const h = hostname.replace(/^\[|\]$/g, "").toLowerCase();
  return h === "localhost" || h === "127.0.0.1" || h === "::1" || h.startsWith("127.");
}

function validateHeaderValue(name, val) {
  if (/[\r\n\0]/.test(val)) {
    throw new Error(`Control character rejected in header '${name}'`);
  }
}

function validateProjectId(pid) {
  if (!pid || pid.length > 128 || pid.includes("..") || !/^[A-Za-z0-9._-]+$/.test(pid)) {
    throw new Error("Invalid project_id");
  }
}

export class ActobaseClient {
  constructor(opts = {}) {
    if (!opts.apiUrl) throw new Error("ActobaseClient requires apiUrl");
    const parsed = new URL(opts.apiUrl);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      throw new Error("apiUrl must use https:// or loopback http://");
    }
    if (parsed.username || parsed.password) {
      throw new Error("Embedded URL credentials are not allowed");
    }
    if (parsed.protocol === "http:" && !isLoopback(parsed.hostname)) {
      throw new Error("Plaintext http:// is restricted to loopback hosts; use https://");
    }
    this.apiUrl = opts.apiUrl.replace(/\/+$/, "");
    this.apiKey = opts.apiKey || "";
    this.projectId = opts.projectId || "";
    if (this.apiKey) validateHeaderValue("Authorization", this.apiKey);
    if (this.projectId) validateProjectId(this.projectId);
    this._fetch = opts.fetch || globalThis.fetch;
    this._edgeClient = opts.edgeClient || null;
  }

  consoleUrl() {
    validateProjectId(this.projectId);
    return `${this.apiUrl}/console/${this.projectId}`;
  }

  get edge() {
    return this._edgeClient;
  }

  async _request(method, path, accept, body, contentType) {
    if (!path.startsWith("/") || /[\r\n\0]/.test(path)) {
      throw new Error("Invalid request path");
    }
    const headers = { Accept: accept };
    if (this.apiKey) headers.Authorization = `Bearer ${this.apiKey}`;
    if (contentType) headers["Content-Type"] = contentType;
    const resp = await this._fetch(`${this.apiUrl}${path}`, { method, headers, body });
    const cl = Number(resp.headers.get("content-length") || "0");
    if (cl > MAX_RESPONSE_BYTES) {
      throw new Error("Response exceeds 64 MiB limit");
    }
    const ab = await resp.arrayBuffer();
    if (ab.byteLength > MAX_RESPONSE_BYTES) {
      throw new Error("Response exceeds 64 MiB limit");
    }
    const bytes = new Uint8Array(ab);
    if (!resp.ok) {
      throw new Error(`HTTP ${resp.status}: ${new TextDecoder().decode(bytes)}`);
    }
    return { status: resp.status, bytes, headers: resp.headers };
  }

  async queryWire(sql) {
    const body = JSON.stringify({ sql });
    const resp = await this._request(
      "POST",
      "/v1/query",
      "application/vnd.actobase.wire+binary",
      body,
      "application/json",
    );
    return decodeColumnar(resp.bytes);
  }

  async autoImport(table, format, mode, data) {
    validateProjectId(this.projectId);
    if (!["csv", "ndjson", "json"].includes(format)) {
      throw new Error("format must be csv, ndjson, or json");
    }
    if (!["merge", "replace"].includes(mode)) {
      throw new Error("mode must be merge or replace");
    }
    const body = JSON.stringify({ format, mode, table, data });
    if (new TextEncoder().encode(body).byteLength > MAX_AUTO_IMPORT_BYTES) {
      throw new Error("Auto-import payload exceeds 256 KiB limit");
    }
    const resp = await this._request(
      "POST",
      `/console/api/${this.projectId}/auto-import`,
      "application/json",
      body,
      "application/json",
    );
    return JSON.parse(new TextDecoder().decode(resp.bytes));
  }

  /**
   * Load a decoded column batch or raw ACW1 frame into the attached local-first edge runtime.
   */
  loadLocalAcw1(tableName, frameOrColumns, schemaOpt = null) {
    if (!this._edgeClient) {
      throw new Error("No local-first edgeClient attached");
    }
    const bytes = frameOrColumns instanceof Uint8Array
      ? frameOrColumns
      : encodeColumnar(frameOrColumns);
    return this._edgeClient.loadAcw1(tableName, bytes, schemaOpt);
  }
}
