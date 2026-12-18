// Auto-generated public TypeScript SDK for schema `LedgerQuickstart` (ACTOWIRE v1).
// Zero external dependencies — standard DataView + TextEncoder/TextDecoder.

export const ACTOWIRE_MAGIC = 0x31574341; // 'ACW1' little-endian
export const ACTOWIRE_VERSION = 1;
export const FLAG_ROW_STRUCT = 0x01;
export const FLAG_HAS_COL_NAMES = 0x04;
export const FLAG_HAS_QUERY_META = 0x08;

export enum ActoDtype {
  i32 = 0, i64 = 1, u32 = 2, u64 = 3, f64 = 4,
  bool = 5, date32 = 6, dict_str = 7, rel = 8, bitcol = 9,
}

export interface LedgerRow {
  id: bigint;
  tier: number;
  region: string;
  amount: bigint;
  score: number;
}

export interface LedgerColumnBatch {
  id: BigUint64Array;
  tier: Uint32Array;
  region: string[];
  amount: BigInt64Array;
  score: Float64Array;
}

export interface ActoWireColumnMeta {
  dtype: ActoDtype;
  colFlags: number;
  nameLen: number;
  dictLen: number;
  byteLen: number;
  name: string;
}

export interface DecodedActoWireFrame {
  version: number;
  flags: number;
  schemaHash: bigint;
  nRows: number;
  nCols: number;
  columns: Record<string, ArrayBufferView | string[]>;
  metas: ActoWireColumnMeta[];
}

const align64 = (n: number): number => (n + 63) & ~63;

export function decodeActoWireV1(buf: ArrayBuffer): DecodedActoWireFrame {
  const dv = new DataView(buf);
  const magic = dv.getUint32(0, true);
  if (magic !== ACTOWIRE_MAGIC) throw new Error('Invalid ACTOWIRE magic');
  const version = dv.getUint8(4);
  const flags = dv.getUint8(5);
  const schemaHash = dv.getBigUint64(8, true);
  const nRows = Number(dv.getBigUint64(16, true));
  const nCols = dv.getUint32(24, true);
  const metaLen = dv.getUint32(28, true);
  const td = new TextDecoder('utf-8');
  let pos = 32;
  const rawMetas: Array<{ dtype: number; colFlags: number; nameLen: number; dictLen: number; byteLen: number }> = [];
  for (let i = 0; i < nCols; i++) {
    rawMetas.push({
      dtype: dv.getUint8(pos),
      colFlags: dv.getUint8(pos + 1),
      nameLen: dv.getUint16(pos + 2, true),
      dictLen: dv.getUint32(pos + 4, true),
      byteLen: Number(dv.getBigUint64(pos + 8, true)),
    });
    pos += 16;
  }
  const metas: ActoWireColumnMeta[] = rawMetas.map((m, i) => {
    let name = `c${i}`;
    if ((flags & FLAG_HAS_COL_NAMES) && m.nameLen > 0) {
      name = td.decode(new Uint8Array(buf, pos, m.nameLen));
      pos += m.nameLen;
    }
    return { ...m, name };
  });
  pos += metaLen;
  let off = align64(pos);
  const columns: Record<string, ArrayBufferView | string[]> = {};
  for (const m of metas) {
    if (m.dtype === ActoDtype.i32 || m.dtype === ActoDtype.date32) {
      columns[m.name] = new Int32Array(buf, off, nRows);
    } else if (m.dtype === ActoDtype.i64) {
      columns[m.name] = new BigInt64Array(buf, off, nRows);
    } else if (m.dtype === ActoDtype.u32 || m.dtype === ActoDtype.rel || m.dtype === ActoDtype.dict_str) {
      columns[m.name] = new Uint32Array(buf, off, nRows);
    } else if (m.dtype === ActoDtype.u64 || m.dtype === ActoDtype.bitcol) {
      columns[m.name] = new BigUint64Array(buf, off, nRows);
    } else if (m.dtype === ActoDtype.f64) {
      columns[m.name] = new Float64Array(buf, off, nRows);
    } else {
      columns[m.name] = new Uint8Array(buf, off, nRows);
    }
    off = align64(off + m.byteLen);
    if (m.dtype === ActoDtype.dict_str && m.dictLen > 0) {
      const dictOffs = new Uint32Array(buf, off, m.dictLen + 1);
      const blobOff = off + (m.dictLen + 1) * 4;
      const dictStrs: string[] = [];
      for (let d = 0; d < m.dictLen; d++) {
        dictStrs.push(td.decode(new Uint8Array(buf, blobOff + dictOffs[d], dictOffs[d + 1] - dictOffs[d])));
      }
      const codes = columns[m.name] as Uint32Array;
      columns[m.name] = Array.from(codes, (c) => dictStrs[c]);
      off = align64(blobOff + dictOffs[m.dictLen]);
    }
    if ((m.colFlags & 0x01) !== 0) {
      off = align64(off + Math.ceil(nRows / 8));
    }
  }
  return { version, flags, schemaHash, nRows, nCols, columns, metas };
}

