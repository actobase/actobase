/**
 * Zero-dependency ACTOWIRE v1 (ACW1) columnar encoder, decoder, and BLAKE2b-64 hasher.
 */

export const ACTOWIRE_MAGIC = "ACW1";
export const ACTOWIRE_VERSION = 1;

export const FLAG_COLUMNAR = 0x00;
export const FLAG_ROW_STRUCT = 0x01;
export const FLAG_HAS_VALIDITY = 0x02;
export const FLAG_HAS_COL_NAMES = 0x04;
export const FLAG_HAS_QUERY_META = 0x08;
export const COL_FLAG_VALIDITY = 0x01;

const HEADER_LEN = 32;
const COL_META_LEN = 16;
const QUERY_META_LEN = 64;
const MAX_COLS = 4096;
const MAX_FRAME_LEN = 512 * 1024 * 1024;

const utf8Enc = new TextEncoder();
const utf8Dec = new TextDecoder("utf-8", { fatal: true });

export const DTYPE_TO_ID = Object.freeze({
  i32: 0,
  i64: 1,
  u32: 2,
  u64: 3,
  f64: 4,
  bool: 5,
  date32: 6,
  dict_str: 7,
  rel: 8,
  bitmap64: 9,
});

export const ID_TO_DTYPE = Object.freeze([
  "i32",
  "i64",
  "u32",
  "u64",
  "f64",
  "bool",
  "date32",
  "dict_str",
  "rel",
  "bitmap64",
]);

function elemSize(dtype) {
  switch (dtype) {
    case "bool":
      return 1;
    case "i32":
    case "u32":
    case "date32":
    case "dict_str":
    case "rel":
      return 4;
    case "i64":
    case "u64":
    case "f64":
    case "bitmap64":
      return 8;
    default:
      throw new Error(`Unsupported ACTOWIRE dtype: ${dtype}`);
  }
}

function align64(n) {
  if (!Number.isSafeInteger(n) || n < 0 || n > MAX_FRAME_LEN) {
    throw new Error("Frame offset overflow");
  }
  return (n + 63) & ~63;
}

// RFC 7693 BLAKE2b-64 (unkeyed, 8-byte little-endian BigInt digest)
const MASK64 = 0xffffffffffffffffn;
const BLAKE2B_IV = [
  0x6a09e667f3bcc908n,
  0xbb67ae8584caa73bn,
  0x3c6ef372fe94f82bn,
  0xa54ff53a5f1d36f1n,
  0x510e527fade682d1n,
  0x9b05688c2b3e6c1fn,
  0x1f83d9abfb41bd6bn,
  0x5be0cd19137e2179n,
];
const BLAKE2B_SIGMA = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
  [14, 10, 4, 8, 9, 15, 13, 6, 1, 12, 0, 2, 11, 7, 5, 3],
  [11, 8, 12, 0, 5, 2, 15, 13, 10, 14, 3, 6, 7, 1, 9, 4],
  [7, 9, 3, 1, 13, 12, 11, 14, 2, 6, 5, 10, 4, 0, 15, 8],
  [9, 0, 5, 7, 2, 4, 10, 15, 14, 1, 11, 12, 6, 8, 3, 13],
  [2, 12, 6, 10, 0, 11, 8, 3, 4, 13, 7, 5, 15, 14, 1, 9],
  [12, 5, 1, 15, 14, 13, 4, 10, 0, 7, 6, 3, 9, 2, 8, 11],
  [13, 11, 7, 14, 12, 1, 3, 9, 5, 0, 15, 4, 8, 6, 2, 10],
  [6, 15, 14, 9, 11, 3, 0, 8, 12, 2, 13, 7, 1, 4, 10, 5],
  [10, 2, 8, 4, 7, 6, 1, 5, 15, 11, 9, 14, 3, 12, 13, 0],
];

function rotr64(x, n) {
  return ((x >> n) | (x << (64n - n))) & MASK64;
}

function b2g(v, a, b, c, d, x, y) {
  v[a] = (v[a] + v[b] + x) & MASK64;
  v[d] = rotr64(v[d] ^ v[a], 32n);
  v[c] = (v[c] + v[d]) & MASK64;
  v[b] = rotr64(v[b] ^ v[c], 24n);
  v[a] = (v[a] + v[b] + y) & MASK64;
  v[d] = rotr64(v[d] ^ v[a], 16n);
  v[c] = (v[c] + v[d]) & MASK64;
  v[b] = rotr64(v[b] ^ v[c], 63n);
}

function b2Compress(h, block, tLo, tHi, last) {
  const dv = new DataView(block.buffer, block.byteOffset, 128);
  const m = new Array(16);
  for (let i = 0; i < 16; i++) m[i] = dv.getBigUint64(i * 8, true);
  const v = new Array(16);
  for (let i = 0; i < 8; i++) {
    v[i] = h[i];
    v[i + 8] = BLAKE2B_IV[i];
  }
  v[12] ^= tLo;
  v[13] ^= tHi;
  if (last) v[14] ^= MASK64;
  for (let r = 0; r < 12; r++) {
    const s = BLAKE2B_SIGMA[r % 10];
    b2g(v, 0, 4, 8, 12, m[s[0]], m[s[1]]);
    b2g(v, 1, 5, 9, 13, m[s[2]], m[s[3]]);
    b2g(v, 2, 6, 10, 14, m[s[4]], m[s[5]]);
    b2g(v, 3, 7, 11, 15, m[s[6]], m[s[7]]);
    b2g(v, 0, 5, 10, 15, m[s[8]], m[s[9]]);
    b2g(v, 1, 6, 11, 12, m[s[10]], m[s[11]]);
    b2g(v, 2, 7, 8, 13, m[s[12]], m[s[13]]);
    b2g(v, 3, 4, 9, 14, m[s[14]], m[s[15]]);
  }
  for (let i = 0; i < 8; i++) h[i] ^= v[i] ^ v[i + 8];
}

export function blake2b64(bytes) {
  const input = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const h = BLAKE2B_IV.slice();
  h[0] ^= 0x01010008n;
  let off = 0;
  let t = 0n;
  while (input.length - off > 128) {
    const blk = input.subarray(off, off + 128);
    t += 128n;
    b2Compress(h, blk, t & MASK64, t >> 64n, false);
    off += 128;
  }
  const lastBlk = new Uint8Array(128);
  const rem = input.length - off;
  lastBlk.set(input.subarray(off), 0);
  t += BigInt(rem);
  b2Compress(h, lastBlk, t & MASK64, t >> 64n, true);
  return h[0];
}

export function schemaHash(specs) {
  let s = "";
  for (const [name, dtype] of specs) {
    s += `${name}:${dtype};`;
  }
  return blake2b64(utf8Enc.encode(s));
}

function packQueryMeta(qm) {
  const out = new Uint8Array(QUERY_META_LEN);
  const dv = new DataView(out.buffer);
  dv.setBigUint64(0, BigInt(qm.totalGroups ?? 0), true);
  dv.setBigUint64(8, BigInt(qm.resultNRows ?? 0), true);
  dv.setFloat64(16, Number(qm.checksumF64 ?? 0), true);
  dv.setBigInt64(24, BigInt(qm.checksumI64 ?? 0), true);
  dv.setFloat64(32, Number(qm.execMs ?? 0), true);
  dv.setFloat64(40, Number(qm.wallMs ?? 0), true);
  dv.setFloat64(48, Number(qm.compileMs ?? 0), true);
  dv.setUint8(56, qm.cacheHit ? 1 : 0);
  dv.setUint8(57, Number(qm.status ?? 0) & 0xff);
  return out;
}

function unpackQueryMeta(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, QUERY_META_LEN);
  return {
    totalGroups: dv.getBigUint64(0, true),
    resultNRows: dv.getBigUint64(8, true),
    checksumF64: dv.getFloat64(16, true),
    checksumI64: dv.getBigInt64(24, true),
    execMs: dv.getFloat64(32, true),
    wallMs: dv.getFloat64(40, true),
    compileMs: dv.getFloat64(48, true),
    cacheHit: dv.getUint8(56) !== 0,
    status: dv.getUint8(57),
  };
}

export function encodeColumnar(columns, opts = {}) {
  const nCols = columns.length;
  if (nCols > MAX_COLS) throw new Error("Too many columns");
  const nRows = nCols > 0 ? columns[0].values.length : 0;

  let flags = FLAG_COLUMNAR | FLAG_HAS_COL_NAMES;
  const specs = [];
  const nameBytes = [];
  let namesTotal = 0;

  for (const col of columns) {
    if (!Object.hasOwn(DTYPE_TO_ID, col.dtype)) {
      throw new Error(`Unsupported dtype: ${col.dtype}`);
    }
    if (col.values.length !== nRows) {
      throw new Error(`Column '${col.name}' length ${col.values.length} != ${nRows}`);
    }
    if (col.validity && col.validity.length !== nRows) {
      throw new Error(`Column '${col.name}' validity length ${col.validity.length} != ${nRows}`);
    }
    if (col.validity) flags |= FLAG_HAS_VALIDITY;
    const nb = utf8Enc.encode(col.name);
    if (nb.length > 65535) throw new Error("Column name too long");
    nameBytes.push(nb);
    namesTotal += nb.length;
    specs.push([col.name, col.dtype]);
  }

  const sh = opts.schemaHash !== undefined ? BigInt(opts.schemaHash) : schemaHash(specs);
  let metaBytes = null;
  if (opts.queryMeta) {
    flags |= FLAG_HAS_QUERY_META;
    metaBytes = packQueryMeta(opts.queryMeta);
  }
  const metaLen = metaBytes ? metaBytes.length : 0;

  let cur = align64(HEADER_LEN + nCols * COL_META_LEN + namesTotal + metaLen);
  const plans = [];

  for (let i = 0; i < nCols; i++) {
    const col = columns[i];
    const es = elemSize(col.dtype);
    const dataLen = nRows * es;
    const dataOff = cur;
    cur = align64(cur + dataLen);

    let dictLen = 0;
    let dictBlob = null;
    let dictOff = 0;
    if (col.dtype === "dict_str") {
      const dict = col.dict || [];
      if (dict.length === 0 && nRows > 0) {
        throw new Error(`Column '${col.name}' has empty dictionary`);
      }
      if (dict.length > 0) {
        dictLen = dict.length;
        const enc = dict.map((s) => utf8Enc.encode(s));
        const totalStr = enc.reduce((a, b) => a + b.length, 0);
        const offsBytes = (dictLen + 1) * 4;
        dictBlob = new Uint8Array(offsBytes + totalStr);
        const dv = new DataView(dictBlob.buffer);
        let pos = 0;
        dv.setUint32(0, 0, true);
        for (let j = 0; j < dictLen; j++) {
          dictBlob.set(enc[j], offsBytes + pos);
          pos += enc[j].length;
          dv.setUint32((j + 1) * 4, pos, true);
        }
        dictOff = cur;
        cur = align64(cur + dictBlob.length);
      }
    }

    let colFlags = 0;
    let valBlob = null;
    let valOff = 0;
    if (col.validity) {
      colFlags |= COL_FLAG_VALIDITY;
      const vlen = (nRows + 7) >> 3;
      valBlob = new Uint8Array(vlen);
      for (let r = 0; r < nRows; r++) {
        if (col.validity[r]) valBlob[r >> 3] |= 1 << (r & 7);
      }
      valOff = cur;
      cur = align64(cur + vlen);
    }

    plans.push({ col, colFlags, nameLen: nameBytes[i].length, dictLen, dataLen, dataOff, dictOff, dictBlob, valOff, valBlob });
  }

  const out = new Uint8Array(cur);
  const dv = new DataView(out.buffer);
  out[0] = 0x41; out[1] = 0x43; out[2] = 0x57; out[3] = 0x31; // "ACW1"
  out[4] = ACTOWIRE_VERSION;
  out[5] = flags;
  dv.setBigUint64(8, sh, true);
  dv.setBigUint64(16, BigInt(nRows), true);
  dv.setUint32(24, nCols, true);
  dv.setUint32(28, metaLen, true);

  let pos = HEADER_LEN;
  for (const p of plans) {
    out[pos] = DTYPE_TO_ID[p.col.dtype];
    out[pos + 1] = p.colFlags;
    dv.setUint16(pos + 2, p.nameLen, true);
    dv.setUint32(pos + 4, p.dictLen, true);
    dv.setBigUint64(pos + 8, BigInt(p.dataLen), true);
    pos += COL_META_LEN;
  }
  for (const nb of nameBytes) {
    out.set(nb, pos);
    pos += nb.length;
  }
  if (metaBytes) {
    out.set(metaBytes, pos);
  }

  for (const p of plans) {
    const { col, dataOff, dataLen, dictOff, dictBlob, valOff, valBlob } = p;
    if (dataLen > 0) {
      const vals = col.values;
      switch (col.dtype) {
        case "i32":
        case "date32":
          for (let r = 0; r < nRows; r++) dv.setInt32(dataOff + r * 4, Number(vals[r]), true);
          break;
        case "i64":
          for (let r = 0; r < nRows; r++) dv.setBigInt64(dataOff + r * 8, BigInt(vals[r]), true);
          break;
        case "u32":
        case "rel":
        case "dict_str":
          for (let r = 0; r < nRows; r++) dv.setUint32(dataOff + r * 4, Number(vals[r]), true);
          break;
        case "u64":
        case "bitmap64":
          for (let r = 0; r < nRows; r++) dv.setBigUint64(dataOff + r * 8, BigInt(vals[r]), true);
          break;
        case "f64":
          for (let r = 0; r < nRows; r++) dv.setFloat64(dataOff + r * 8, Number(vals[r]), true);
          break;
        case "bool":
          for (let r = 0; r < nRows; r++) out[dataOff + r] = vals[r] ? 1 : 0;
          break;
      }
    }
    if (dictBlob) out.set(dictBlob, dictOff);
    if (valBlob) out.set(valBlob, valOff);
  }

  return out;
}

export function decodeColumnar(input) {
  const buf = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (buf.byteLength < HEADER_LEN) throw new Error("Frame truncated before header");
  if (buf.byteLength > MAX_FRAME_LEN) throw new Error("Frame exceeds max size");
  if (buf[0] !== 0x41 || buf[1] !== 0x43 || buf[2] !== 0x57 || buf[3] !== 0x31) {
    throw new Error("Invalid ACW1 magic");
  }
  if (buf[4] !== ACTOWIRE_VERSION) throw new Error(`Unsupported ACW1 version: ${buf[4]}`);
  const flags = buf[5];
  if (flags & FLAG_ROW_STRUCT) throw new Error("Row-struct frames are not supported");

  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const schemaHashVal = dv.getBigUint64(8, true);
  const nRowsBig = dv.getBigUint64(16, true);
  if (nRowsBig > BigInt(MAX_FRAME_LEN)) throw new Error("n_rows exceeds limit");
  const nRows = Number(nRowsBig);
  const nCols = dv.getUint32(24, true);
  const metaLen = dv.getUint32(28, true);
  if (nCols > MAX_COLS) throw new Error("Too many columns");

  const metasEnd = HEADER_LEN + nCols * COL_META_LEN;
  if (metasEnd > buf.byteLength) throw new Error("Truncated column metadata");

  const metas = [];
  let pos = HEADER_LEN;
  for (let i = 0; i < nCols; i++) {
    const dtId = buf[pos];
    if (dtId >= ID_TO_DTYPE.length) throw new Error(`Unknown dtype id: ${dtId}`);
    const dataLenBig = dv.getBigUint64(pos + 8, true);
    if (dataLenBig > BigInt(MAX_FRAME_LEN)) throw new Error("data_len exceeds limit");
    metas.push({
      dtype: ID_TO_DTYPE[dtId],
      colFlags: buf[pos + 1],
      nameLen: dv.getUint16(pos + 2, true),
      dictLen: dv.getUint32(pos + 4, true),
      dataLen: Number(dataLenBig),
    });
    pos += COL_META_LEN;
  }

  const hasNames = (flags & FLAG_HAS_COL_NAMES) !== 0;
  const names = [];
  for (let i = 0; i < nCols; i++) {
    const nl = metas[i].nameLen;
    if (hasNames && nl > 0) {
      if (pos + nl > buf.byteLength) throw new Error("Truncated column name");
      names.push(utf8Dec.decode(buf.subarray(pos, pos + nl)));
      pos += nl;
    } else {
      names.push(`c${i}`);
    }
  }

  let queryMeta = null;
  if (metaLen > 0) {
    if (pos + metaLen > buf.byteLength) throw new Error("Truncated QueryMeta");
    if ((flags & FLAG_HAS_QUERY_META) !== 0 && metaLen === QUERY_META_LEN) {
      queryMeta = unpackQueryMeta(buf.subarray(pos, pos + metaLen));
    }
    pos += metaLen;
  }

  let cur = align64(pos);
  const columns = {};
  const dicts = {};
  const validMasks = {};
  const colDtypes = [];

  for (let i = 0; i < nCols; i++) {
    const m = metas[i];
    const name = names[i];
    colDtypes.push(m.dtype);
    const expected = nRows * elemSize(m.dtype);
    if (m.dataLen !== expected) {
      throw new Error(`Column '${name}' data_len ${m.dataLen} != expected ${expected}`);
    }
    if (cur + m.dataLen > buf.byteLength) throw new Error("Truncated column data");

    const raw = buf.subarray(cur, cur + m.dataLen);
    // Use zero-copy TypedArray views when 8-byte aligned inside ArrayBuffer
    const absOff = buf.byteOffset + cur;
    let typed;
    if (m.dtype === "bool") {
      typed = raw;
    } else if (m.dtype === "i32" || m.dtype === "date32") {
      typed = (absOff & 3) === 0 ? new Int32Array(buf.buffer, absOff, nRows) : new Int32Array(raw.slice().buffer);
    } else if (m.dtype === "u32" || m.dtype === "rel" || m.dtype === "dict_str") {
      typed = (absOff & 3) === 0 ? new Uint32Array(buf.buffer, absOff, nRows) : new Uint32Array(raw.slice().buffer);
    } else if (m.dtype === "i64") {
      typed = (absOff & 7) === 0 ? new BigInt64Array(buf.buffer, absOff, nRows) : new BigInt64Array(raw.slice().buffer);
    } else if (m.dtype === "u64" || m.dtype === "bitmap64") {
      typed = (absOff & 7) === 0 ? new BigUint64Array(buf.buffer, absOff, nRows) : new BigUint64Array(raw.slice().buffer);
    } else {
      typed = (absOff & 7) === 0 ? new Float64Array(buf.buffer, absOff, nRows) : new Float64Array(raw.slice().buffer);
    }
    columns[name] = typed;
    cur = align64(cur + m.dataLen);

    if (m.dtype === "dict_str" && m.dictLen > 0) {
      const offsBytes = (m.dictLen + 1) * 4;
      if (cur + offsBytes > buf.byteLength) throw new Error("Truncated dict offsets");
      const blobLen = dv.getUint32(cur + offsBytes - 4, true);
      const blobStart = cur + offsBytes;
      if (blobStart + blobLen > buf.byteLength) throw new Error("Truncated dict blob");
      let prev = dv.getUint32(cur, true);
      if (prev !== 0) throw new Error("dict offsets[0] must be 0");
      const dlist = new Array(m.dictLen);
      for (let j = 0; j < m.dictLen; j++) {
        const next = dv.getUint32(cur + (j + 1) * 4, true);
        if (next < prev || next > blobLen) throw new Error("Non-monotonic dict offset");
        dlist[j] = utf8Dec.decode(buf.subarray(blobStart + prev, blobStart + next));
        prev = next;
      }
      for (let r = 0; r < nRows; r++) {
        if (typed[r] >= dlist.length) throw new Error("Dict code out of range");
      }
      dicts[name] = dlist;
      cur = align64(blobStart + blobLen);
    } else if (m.dtype === "dict_str" && nRows > 0) {
      throw new Error("dict_str has rows but empty dictionary");
    }

    if (m.colFlags & COL_FLAG_VALIDITY) {
      const vlen = (nRows + 7) >> 3;
      if (cur + vlen > buf.byteLength) throw new Error("Truncated validity bitmap");
      validMasks[name] = buf.subarray(cur, cur + vlen);
      cur = align64(cur + vlen);
    }
  }

  return {
    schemaHash: schemaHashVal,
    nRows,
    nCols,
    flags,
    colNames: names,
    colDtypes,
    columns,
    dicts,
    validMasks,
    queryMeta,
  };
}

export function isRowValid(batch, colName, row) {
  const mask = batch.validMasks[colName];
  if (!mask) return row >= 0 && row < batch.nRows;
  return ((mask[row >> 3] >> (row & 7)) & 1) !== 0;
}
