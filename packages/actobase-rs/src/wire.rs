use crate::error::{ActobaseError, Result};

pub const ACTOWIRE_MAGIC: &[u8; 4] = b"ACW1";
pub const ACTOWIRE_VERSION: u8 = 1;

pub const FLAG_COLUMNAR: u8 = 0x00;
pub const FLAG_ROW_STRUCT: u8 = 0x01;
pub const FLAG_HAS_VALIDITY: u8 = 0x02;
pub const FLAG_HAS_COL_NAMES: u8 = 0x04;
pub const FLAG_HAS_QUERY_META: u8 = 0x08;

pub const COL_FLAG_VALIDITY: u8 = 0x01;

pub const HEADER_LEN: usize = 32;
pub const COL_META_LEN: usize = 16;
pub const QUERY_META_LEN: usize = 64;
const MAX_COLS: usize = 4096;
const MAX_FRAME_LEN: usize = 512 * 1024 * 1024;

#[inline]
fn align64(n: usize) -> Result<usize> {
    n.checked_add(63)
        .map(|v| v & !63)
        .ok_or_else(|| ActobaseError::WireFormat("alignment overflow".into()))
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[repr(u8)]
pub enum DType {
    I32 = 0,
    I64 = 1,
    U32 = 2,
    U64 = 3,
    F64 = 4,
    Bool = 5,
    Date32 = 6,
    DictStr = 7,
    Rel = 8,
    Bitmap64 = 9,
}

impl DType {
    pub fn from_id(id: u8) -> Result<Self> {
        match id {
            0 => Ok(Self::I32),
            1 => Ok(Self::I64),
            2 => Ok(Self::U32),
            3 => Ok(Self::U64),
            4 => Ok(Self::F64),
            5 => Ok(Self::Bool),
            6 => Ok(Self::Date32),
            7 => Ok(Self::DictStr),
            8 => Ok(Self::Rel),
            9 => Ok(Self::Bitmap64),
            _ => Err(ActobaseError::WireFormat(format!("unknown dtype id: {id}"))),
        }
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Self::I32 => "i32",
            Self::I64 => "i64",
            Self::U32 => "u32",
            Self::U64 => "u64",
            Self::F64 => "f64",
            Self::Bool => "bool",
            Self::Date32 => "date32",
            Self::DictStr => "dict_str",
            Self::Rel => "rel",
            Self::Bitmap64 => "bitmap64",
        }
    }

    pub fn elem_size(self) -> usize {
        match self {
            Self::Bool => 1,
            Self::I32 | Self::U32 | Self::Date32 | Self::DictStr | Self::Rel => 4,
            Self::I64 | Self::U64 | Self::F64 | Self::Bitmap64 => 8,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Default)]
pub struct QueryMeta {
    pub total_groups: u64,
    pub result_n_rows: u64,
    pub checksum_f64: f64,
    pub checksum_i64: i64,
    pub exec_ms: f64,
    pub wall_ms: f64,
    pub compile_ms: f64,
    pub cache_hit: bool,
    pub status: u8,
}

impl QueryMeta {
    pub fn pack(&self) -> [u8; QUERY_META_LEN] {
        let mut out = [0u8; QUERY_META_LEN];
        out[0..8].copy_from_slice(&self.total_groups.to_le_bytes());
        out[8..16].copy_from_slice(&self.result_n_rows.to_le_bytes());
        out[16..24].copy_from_slice(&self.checksum_f64.to_le_bytes());
        out[24..32].copy_from_slice(&self.checksum_i64.to_le_bytes());
        out[32..40].copy_from_slice(&self.exec_ms.to_le_bytes());
        out[40..48].copy_from_slice(&self.wall_ms.to_le_bytes());
        out[48..56].copy_from_slice(&self.compile_ms.to_le_bytes());
        out[56] = u8::from(self.cache_hit);
        out[57] = self.status;
        out
    }

    pub fn unpack(buf: &[u8]) -> Result<Self> {
        if buf.len() != QUERY_META_LEN {
            return Err(ActobaseError::WireFormat("invalid QueryMeta length".into()));
        }
        Ok(Self {
            total_groups: u64::from_le_bytes(buf[0..8].try_into().unwrap()),
            result_n_rows: u64::from_le_bytes(buf[8..16].try_into().unwrap()),
            checksum_f64: f64::from_le_bytes(buf[16..24].try_into().unwrap()),
            checksum_i64: i64::from_le_bytes(buf[24..32].try_into().unwrap()),
            exec_ms: f64::from_le_bytes(buf[32..40].try_into().unwrap()),
            wall_ms: f64::from_le_bytes(buf[40..48].try_into().unwrap()),
            compile_ms: f64::from_le_bytes(buf[48..56].try_into().unwrap()),
            cache_hit: buf[56] != 0,
            status: buf[57],
        })
    }
}

/// Owned column values for encoding ACTOWIRE v1 frames.
#[derive(Debug, Clone)]
pub enum ColumnData {
    I32(Vec<i32>),
    I64(Vec<i64>),
    U32(Vec<u32>),
    U64(Vec<u64>),
    F64(Vec<f64>),
    Bool(Vec<u8>),
    Date32(Vec<i32>),
    DictStr { codes: Vec<u32>, dict: Vec<String> },
    Rel(Vec<u32>),
    Bitmap64(Vec<u64>),
}

impl ColumnData {
    pub fn dtype(&self) -> DType {
        match self {
            Self::I32(_) => DType::I32,
            Self::I64(_) => DType::I64,
            Self::U32(_) => DType::U32,
            Self::U64(_) => DType::U64,
            Self::F64(_) => DType::F64,
            Self::Bool(_) => DType::Bool,
            Self::Date32(_) => DType::Date32,
            Self::DictStr { .. } => DType::DictStr,
            Self::Rel(_) => DType::Rel,
            Self::Bitmap64(_) => DType::Bitmap64,
        }
    }

    pub fn len(&self) -> usize {
        match self {
            Self::I32(v) | Self::Date32(v) => v.len(),
            Self::I64(v) => v.len(),
            Self::U32(v) | Self::Rel(v) => v.len(),
            Self::U64(v) | Self::Bitmap64(v) => v.len(),
            Self::F64(v) => v.len(),
            Self::Bool(v) => v.len(),
            Self::DictStr { codes, .. } => codes.len(),
        }
    }

    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }

    pub fn dict_from_strings<S: AsRef<str>>(values: &[S]) -> Self {
        use std::collections::HashMap;
        let mut map: HashMap<&str, u32> = HashMap::new();
        let mut dict = Vec::new();
        let mut codes = Vec::with_capacity(values.len());
        for s in values {
            let key = s.as_ref();
            let id = match map.get(key) {
                Some(&existing) => existing,
                None => {
                    let next = dict.len() as u32;
                    dict.push(key.to_owned());
                    map.insert(key, next);
                    next
                }
            };
            codes.push(id);
        }
        Self::DictStr { codes, dict }
    }

    fn write_raw_le(&self, dst: &mut [u8]) {
        match self {
            Self::I32(v) | Self::Date32(v) => {
                for (i, x) in v.iter().enumerate() {
                    dst[i * 4..i * 4 + 4].copy_from_slice(&x.to_le_bytes());
                }
            }
            Self::I64(v) => {
                for (i, x) in v.iter().enumerate() {
                    dst[i * 8..i * 8 + 8].copy_from_slice(&x.to_le_bytes());
                }
            }
            Self::U32(v) | Self::Rel(v) => {
                for (i, x) in v.iter().enumerate() {
                    dst[i * 4..i * 4 + 4].copy_from_slice(&x.to_le_bytes());
                }
            }
            Self::U64(v) | Self::Bitmap64(v) => {
                for (i, x) in v.iter().enumerate() {
                    dst[i * 8..i * 8 + 8].copy_from_slice(&x.to_le_bytes());
                }
            }
            Self::F64(v) => {
                for (i, x) in v.iter().enumerate() {
                    dst[i * 8..i * 8 + 8].copy_from_slice(&x.to_le_bytes());
                }
            }
            Self::Bool(v) => {
                for (i, x) in v.iter().enumerate() {
                    dst[i] = u8::from(*x != 0);
                }
            }
            Self::DictStr { codes, .. } => {
                for (i, x) in codes.iter().enumerate() {
                    dst[i * 4..i * 4 + 4].copy_from_slice(&x.to_le_bytes());
                }
            }
        }
    }
}

/// Zero-copy borrowed view of a single column inside an ACTOWIRE v1 frame.
#[derive(Debug, Clone)]
pub struct ColumnView<'a> {
    pub name: &'a str,
    pub dtype: DType,
    pub n_rows: usize,
    pub data: &'a [u8],
    pub dict: Vec<&'a str>,
    pub validity: Option<&'a [u8]>,
}

impl<'a> ColumnView<'a> {
    #[inline]
    pub fn is_valid(&self, row: usize) -> bool {
        if row >= self.n_rows {
            return false;
        }
        match self.validity {
            None => true,
            Some(bits) => ((bits[row >> 3] >> (row & 7)) & 1) != 0,
        }
    }

    pub fn get_i32(&self, row: usize) -> Result<i32> {
        self.check_dtype_row(&[DType::I32, DType::Date32], row)?;
        let o = row * 4;
        Ok(i32::from_le_bytes(self.data[o..o + 4].try_into().unwrap()))
    }

    pub fn get_i64(&self, row: usize) -> Result<i64> {
        self.check_dtype_row(&[DType::I64], row)?;
        let o = row * 8;
        Ok(i64::from_le_bytes(self.data[o..o + 8].try_into().unwrap()))
    }

    pub fn get_u32(&self, row: usize) -> Result<u32> {
        self.check_dtype_row(&[DType::U32, DType::Rel, DType::DictStr], row)?;
        let o = row * 4;
        Ok(u32::from_le_bytes(self.data[o..o + 4].try_into().unwrap()))
    }

    pub fn get_u64(&self, row: usize) -> Result<u64> {
        self.check_dtype_row(&[DType::U64, DType::Bitmap64], row)?;
        let o = row * 8;
        Ok(u64::from_le_bytes(self.data[o..o + 8].try_into().unwrap()))
    }

    pub fn get_f64(&self, row: usize) -> Result<f64> {
        self.check_dtype_row(&[DType::F64], row)?;
        let o = row * 8;
        Ok(f64::from_le_bytes(self.data[o..o + 8].try_into().unwrap()))
    }

    pub fn get_bool(&self, row: usize) -> Result<bool> {
        self.check_dtype_row(&[DType::Bool], row)?;
        Ok(self.data[row] != 0)
    }

    pub fn get_dict_str(&self, row: usize) -> Result<&'a str> {
        self.check_dtype_row(&[DType::DictStr], row)?;
        let code = self.get_u32(row)? as usize;
        self.dict
            .get(code)
            .copied()
            .ok_or_else(|| ActobaseError::WireFormat("dictionary code out of range".into()))
    }

    /// Borrow an aligned primitive slice zero-copy on little-endian hosts.
    #[cfg(target_endian = "little")]
    pub fn as_i64_slice(&self) -> Result<&'a [i64]> {
        if self.dtype != DType::I64 {
            return Err(ActobaseError::WireFormat("column is not i64".into()));
        }
        if (self.data.as_ptr() as usize) % std::mem::align_of::<i64>() != 0 {
            return Err(ActobaseError::WireFormat("unaligned i64 buffer".into()));
        }
        // SAFETY: dtype verified, length is n_rows * 8, alignment checked, little-endian target.
        Ok(unsafe { std::slice::from_raw_parts(self.data.as_ptr() as *const i64, self.n_rows) })
    }

    #[cfg(target_endian = "little")]
    pub fn as_f64_slice(&self) -> Result<&'a [f64]> {
        if self.dtype != DType::F64 {
            return Err(ActobaseError::WireFormat("column is not f64".into()));
        }
        if (self.data.as_ptr() as usize) % std::mem::align_of::<f64>() != 0 {
            return Err(ActobaseError::WireFormat("unaligned f64 buffer".into()));
        }
        Ok(unsafe { std::slice::from_raw_parts(self.data.as_ptr() as *const f64, self.n_rows) })
    }

    fn check_dtype_row(&self, allowed: &[DType], row: usize) -> Result<()> {
        if !allowed.contains(&self.dtype) {
            return Err(ActobaseError::WireFormat(format!(
                "column '{}' has dtype {}, incompatible with accessor",
                self.name,
                self.dtype.as_str()
            )));
        }
        if row >= self.n_rows {
            return Err(ActobaseError::WireFormat("row index out of bounds".into()));
        }
        Ok(())
    }
}

/// Zero-copy borrowed decoded ACTOWIRE v1 batch.
#[derive(Debug, Clone)]
pub struct WireBatchView<'a> {
    pub schema_hash: u64,
    pub n_rows: usize,
    pub flags: u8,
    pub columns: Vec<ColumnView<'a>>,
    pub query_meta: Option<QueryMeta>,
}

impl<'a> WireBatchView<'a> {
    pub fn column(&self, name: &str) -> Option<&ColumnView<'a>> {
        self.columns.iter().find(|c| c.name == name)
    }
}

/// Owned decoded batch container (convenient for client responses).
#[derive(Debug, Clone)]
pub struct WireBatch {
    raw: Vec<u8>,
}

impl WireBatch {
    pub fn from_bytes(raw: Vec<u8>) -> Result<Self> {
        let _ = decode_columnar(&raw)?;
        Ok(Self { raw })
    }

    pub fn view(&self) -> Result<WireBatchView<'_>> {
        decode_columnar(&self.raw)
    }

    pub fn as_bytes(&self) -> &[u8] {
        &self.raw
    }
}

// ============================================================================
// RFC 7693 BLAKE2b-64 (unkeyed, 8-byte digest, little-endian u64)
// ============================================================================

const BLAKE2B_IV: [u64; 8] = [
    0x6a09e667f3bcc908,
    0xbb67ae8584caa73b,
    0x3c6ef372fe94f82b,
    0xa54ff53a5f1d36f1,
    0x510e527fade682d1,
    0x9b05688c2b3e6c1f,
    0x1f83d9abfb41bd6b,
    0x5be0cd19137e2179,
];

const BLAKE2B_SIGMA: [[usize; 16]; 10] = [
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

#[inline]
fn blake2b_g(v: &mut [u64; 16], a: usize, b: usize, c: usize, d: usize, x: u64, y: u64) {
    v[a] = v[a].wrapping_add(v[b]).wrapping_add(x);
    v[d] = (v[d] ^ v[a]).rotate_right(32);
    v[c] = v[c].wrapping_add(v[d]);
    v[b] = (v[b] ^ v[c]).rotate_right(24);
    v[a] = v[a].wrapping_add(v[b]).wrapping_add(y);
    v[d] = (v[d] ^ v[a]).rotate_right(16);
    v[c] = v[c].wrapping_add(v[d]);
    v[b] = (v[b] ^ v[c]).rotate_right(63);
}

fn blake2b_compress(h: &mut [u64; 8], block: &[u8; 128], t: u128, last: bool) {
    let mut m = [0u64; 16];
    for (i, slot) in m.iter_mut().enumerate() {
        *slot = u64::from_le_bytes(block[i * 8..i * 8 + 8].try_into().unwrap());
    }
    let mut v = [0u64; 16];
    v[..8].copy_from_slice(h);
    v[8..].copy_from_slice(&BLAKE2B_IV);
    v[12] ^= t as u64;
    v[13] ^= (t >> 64) as u64;
    if last {
        v[14] = !v[14];
    }
    for r in 0..12 {
        let s = &BLAKE2B_SIGMA[r % 10];
        blake2b_g(&mut v, 0, 4, 8, 12, m[s[0]], m[s[1]]);
        blake2b_g(&mut v, 1, 5, 9, 13, m[s[2]], m[s[3]]);
        blake2b_g(&mut v, 2, 6, 10, 14, m[s[4]], m[s[5]]);
        blake2b_g(&mut v, 3, 7, 11, 15, m[s[6]], m[s[7]]);
        blake2b_g(&mut v, 0, 5, 10, 15, m[s[8]], m[s[9]]);
        blake2b_g(&mut v, 1, 6, 11, 12, m[s[10]], m[s[11]]);
        blake2b_g(&mut v, 2, 7, 8, 13, m[s[12]], m[s[13]]);
        blake2b_g(&mut v, 3, 4, 9, 14, m[s[14]], m[s[15]]);
    }
    for i in 0..8 {
        h[i] ^= v[i] ^ v[i + 8];
    }
}

pub fn blake2b_64(data: &[u8]) -> u64 {
    let mut h = BLAKE2B_IV;
    h[0] ^= 0x0101_0008;
    let mut off = 0usize;
    let mut t: u128 = 0;
    while data.len().saturating_sub(off) > 128 {
        let mut blk = [0u8; 128];
        blk.copy_from_slice(&data[off..off + 128]);
        t += 128;
        blake2b_compress(&mut h, &blk, t, false);
        off += 128;
    }
    let mut last_blk = [0u8; 128];
    let rem = data.len() - off;
    last_blk[..rem].copy_from_slice(&data[off..]);
    t += rem as u128;
    blake2b_compress(&mut h, &last_blk, t, true);
    h[0]
}

pub fn schema_hash(cols: &[(&str, DType)]) -> u64 {
    let mut buf = String::new();
    for (name, dt) in cols {
        buf.push_str(name);
        buf.push(':');
        buf.push_str(dt.as_str());
        buf.push(';');
    }
    blake2b_64(buf.as_bytes())
}

pub fn schema_hash_table(table_name: &str, cols: &[(&str, DType, bool)]) -> u64 {
    let mut buf = format!("T:{table_name}:");
    for (name, dt, nullable) in cols {
        buf.push_str(name);
        buf.push(':');
        buf.push_str(dt.as_str());
        buf.push(':');
        buf.push(if *nullable { '1' } else { '0' });
        buf.push(';');
    }
    blake2b_64(buf.as_bytes())
}

// ============================================================================
// Encoder & Zero-Copy Decoder
// ============================================================================

pub fn encode_columnar(
    columns: &[(&str, ColumnData, Option<&[u8]>)],
    query_meta: Option<&QueryMeta>,
    explicit_schema_hash: Option<u64>,
) -> Result<Vec<u8>> {
    if columns.len() > MAX_COLS {
        return Err(ActobaseError::InvalidInput("too many columns".into()));
    }
    let n_cols = columns.len();
    let n_rows = if let Some((_, first, _)) = columns.first() {
        first.len()
    } else {
        0
    };

    let mut flags = FLAG_COLUMNAR | FLAG_HAS_COL_NAMES;
    let mut names_total = 0usize;
    let mut spec_pairs = Vec::with_capacity(n_cols);

    for (name, data, val_opt) in columns {
        if data.len() != n_rows {
            return Err(ActobaseError::InvalidInput(format!(
                "column '{name}' length {} != {n_rows}",
                data.len()
            )));
        }
        if name.len() > u16::MAX as usize {
            return Err(ActobaseError::InvalidInput("column name too long".into()));
        }
        if let Some(mask) = val_opt {
            if mask.len() != n_rows {
                return Err(ActobaseError::InvalidInput(format!(
                    "validity mask length {} != {n_rows}",
                    mask.len()
                )));
            }
            flags |= FLAG_HAS_VALIDITY;
        }
        names_total += name.len();
        spec_pairs.push((*name, data.dtype()));
    }

    let sh = explicit_schema_hash.unwrap_or_else(|| schema_hash(&spec_pairs));
    let meta_bytes = match query_meta {
        Some(qm) => {
            flags |= FLAG_HAS_QUERY_META;
            Some(qm.pack())
        }
        None => None,
    };
    let meta_len = meta_bytes.as_ref().map_or(0, |b| b.len());

    struct ColPlan {
        dtype: DType,
        col_flags: u8,
        name_len: u16,
        dict_len: u32,
        data_len: usize,
        data_off: usize,
        dict_off: usize,
        dict_blob: Vec<u8>,
        val_off: usize,
        val_blob: Vec<u8>,
    }

    let hdr_end = HEADER_LEN + n_cols * COL_META_LEN + names_total + meta_len;
    let mut cur = align64(hdr_end)?;
    let mut plans = Vec::with_capacity(n_cols);

    for (_name, data, val_opt) in columns {
        let dt = data.dtype();
        let data_len = n_rows
            .checked_mul(dt.elem_size())
            .ok_or_else(|| ActobaseError::WireFormat("column size overflow".into()))?;
        let data_off = cur;
        cur = align64(
            cur.checked_add(data_len)
                .ok_or_else(|| ActobaseError::WireFormat("frame offset overflow".into()))?,
        )?;

        let mut dict_len = 0u32;
        let mut dict_blob = Vec::new();
        let mut dict_off = 0usize;
        if let ColumnData::DictStr { codes, dict } = data {
            if dict.len() > u32::MAX as usize {
                return Err(ActobaseError::InvalidInput("dictionary too large".into()));
            }
            for &c in codes {
                if (c as usize) >= dict.len() && !dict.is_empty() {
                    return Err(ActobaseError::InvalidInput(
                        "dictionary code out of bounds".into(),
                    ));
                }
                if dict.is_empty() && !codes.is_empty() {
                    return Err(ActobaseError::InvalidInput(
                        "empty dictionary with non-empty codes".into(),
                    ));
                }
            }
            dict_len = dict.len() as u32;
            if !dict.is_empty() {
                let offs_len = (dict.len() + 1) * 4;
                let total_str: usize = dict.iter().map(|s| s.len()).sum();
                if total_str > u32::MAX as usize {
                    return Err(ActobaseError::InvalidInput("dict blob too large".into()));
                }
                dict_blob.resize(offs_len + total_str, 0);
                let mut pos = 0usize;
                dict_blob[0..4].copy_from_slice(&0u32.to_le_bytes());
                for (i, s) in dict.iter().enumerate() {
                    dict_blob[offs_len + pos..offs_len + pos + s.len()]
                        .copy_from_slice(s.as_bytes());
                    pos += s.len();
                    dict_blob[(i + 1) * 4..(i + 2) * 4]
                        .copy_from_slice(&(pos as u32).to_le_bytes());
                }
                dict_off = cur;
                cur = align64(cur.checked_add(dict_blob.len()).ok_or_else(|| {
                    ActobaseError::WireFormat("frame offset overflow".into())
                })?)?;
            }
        }

        let mut col_flags = 0u8;
        let mut val_off = 0usize;
        let mut val_blob = Vec::new();
        if let Some(mask) = val_opt {
            col_flags |= COL_FLAG_VALIDITY;
            let vlen = n_rows.div_ceil(8);
            val_blob.resize(vlen, 0);
            for (r, &b) in mask.iter().enumerate() {
                if b != 0 {
                    val_blob[r >> 3] |= 1u8 << (r & 7);
                }
            }
            val_off = cur;
            cur = align64(
                cur.checked_add(vlen)
                    .ok_or_else(|| ActobaseError::WireFormat("frame offset overflow".into()))?,
            )?;
        }

        plans.push(ColPlan {
            dtype: dt,
            col_flags,
            name_len: _name.len() as u16,
            dict_len,
            data_len,
            data_off,
            dict_off,
            dict_blob,
            val_off,
            val_blob,
        });
    }

    if cur > MAX_FRAME_LEN {
        return Err(ActobaseError::WireFormat("encoded frame exceeds limit".into()));
    }

    let mut out = vec![0u8; cur];
    out[0..4].copy_from_slice(ACTOWIRE_MAGIC);
    out[4] = ACTOWIRE_VERSION;
    out[5] = flags;
    out[8..16].copy_from_slice(&sh.to_le_bytes());
    out[16..24].copy_from_slice(&(n_rows as u64).to_le_bytes());
    out[24..28].copy_from_slice(&(n_cols as u32).to_le_bytes());
    out[28..32].copy_from_slice(&(meta_len as u32).to_le_bytes());

    let mut pos = HEADER_LEN;
    for p in &plans {
        out[pos] = p.dtype as u8;
        out[pos + 1] = p.col_flags;
        out[pos + 2..pos + 4].copy_from_slice(&p.name_len.to_le_bytes());
        out[pos + 4..pos + 8].copy_from_slice(&p.dict_len.to_le_bytes());
        out[pos + 8..pos + 16].copy_from_slice(&(p.data_len as u64).to_le_bytes());
        pos += COL_META_LEN;
    }
    for (name, _, _) in columns {
        let nb = name.as_bytes();
        out[pos..pos + nb.len()].copy_from_slice(nb);
        pos += nb.len();
    }
    if let Some(mb) = meta_bytes {
        out[pos..pos + mb.len()].copy_from_slice(&mb);
    }

    for (p, (_, data, _)) in plans.iter().zip(columns.iter()) {
        if p.data_len > 0 {
            data.write_raw_le(&mut out[p.data_off..p.data_off + p.data_len]);
        }
        if !p.dict_blob.is_empty() {
            out[p.dict_off..p.dict_off + p.dict_blob.len()].copy_from_slice(&p.dict_blob);
        }
        if !p.val_blob.is_empty() {
            out[p.val_off..p.val_off + p.val_blob.len()].copy_from_slice(&p.val_blob);
        }
    }

    Ok(out)
}

pub fn decode_columnar(buf: &[u8]) -> Result<WireBatchView<'_>> {
    if buf.len() < HEADER_LEN {
        return Err(ActobaseError::WireFormat("frame truncated before header".into()));
    }
    if buf.len() > MAX_FRAME_LEN {
        return Err(ActobaseError::WireFormat("frame exceeds max size".into()));
    }
    if &buf[0..4] != ACTOWIRE_MAGIC {
        return Err(ActobaseError::WireFormat("invalid ACW1 magic".into()));
    }
    if buf[4] != ACTOWIRE_VERSION {
        return Err(ActobaseError::WireFormat("unsupported ACW1 version".into()));
    }
    let flags = buf[5];
    if (flags & FLAG_ROW_STRUCT) != 0 {
        return Err(ActobaseError::WireFormat(
            "row-struct frames are not supported by columnar decoder".into(),
        ));
    }
    let schema_hash = u64::from_le_bytes(buf[8..16].try_into().unwrap());
    let n_rows_u64 = u64::from_le_bytes(buf[16..24].try_into().unwrap());
    let n_cols = u32::from_le_bytes(buf[24..28].try_into().unwrap()) as usize;
    let meta_len = u32::from_le_bytes(buf[28..32].try_into().unwrap()) as usize;
    let n_rows = usize::try_from(n_rows_u64)
        .map_err(|_| ActobaseError::WireFormat("n_rows overflow".into()))?;

    if n_cols > MAX_COLS {
        return Err(ActobaseError::WireFormat("n_cols exceeds limit".into()));
    }
    let metas_end = HEADER_LEN
        .checked_add(n_cols.checked_mul(COL_META_LEN).ok_or_else(|| {
            ActobaseError::WireFormat("column metadata size overflow".into())
        })?)
        .ok_or_else(|| ActobaseError::WireFormat("header end overflow".into()))?;
    if metas_end > buf.len() {
        return Err(ActobaseError::WireFormat("truncated column metadata".into()));
    }

    struct RawMeta {
        dtype: DType,
        col_flags: u8,
        name_len: usize,
        dict_len: usize,
        data_len: usize,
    }
    let mut metas = Vec::with_capacity(n_cols);
    let mut pos = HEADER_LEN;
    for _ in 0..n_cols {
        let dtype = DType::from_id(buf[pos])?;
        let col_flags = buf[pos + 1];
        let name_len = u16::from_le_bytes(buf[pos + 2..pos + 4].try_into().unwrap()) as usize;
        let dict_len = u32::from_le_bytes(buf[pos + 4..pos + 8].try_into().unwrap()) as usize;
        let data_len_u64 = u64::from_le_bytes(buf[pos + 8..pos + 16].try_into().unwrap());
        let data_len = usize::try_from(data_len_u64)
            .map_err(|_| ActobaseError::WireFormat("data_len overflow".into()))?;
        metas.push(RawMeta {
            dtype,
            col_flags,
            name_len,
            dict_len,
            data_len,
        });
        pos += COL_META_LEN;
    }

    let has_names = (flags & FLAG_HAS_COL_NAMES) != 0;
    let mut names = Vec::with_capacity(n_cols);
    for m in &metas {
        if has_names && m.name_len > 0 {
            let end = pos
                .checked_add(m.name_len)
                .ok_or_else(|| ActobaseError::WireFormat("name table overflow".into()))?;
            if end > buf.len() {
                return Err(ActobaseError::WireFormat("truncated column name".into()));
            }
            let s = std::str::from_utf8(&buf[pos..end])
                .map_err(|_| ActobaseError::WireFormat("invalid UTF-8 column name".into()))?;
            names.push(s);
            pos = end;
        } else {
            names.push("");
        }
    }

    let mut query_meta = None;
    if meta_len > 0 {
        let end = pos
            .checked_add(meta_len)
            .ok_or_else(|| ActobaseError::WireFormat("query meta overflow".into()))?;
        if end > buf.len() {
            return Err(ActobaseError::WireFormat("truncated QueryMeta".into()));
        }
        if (flags & FLAG_HAS_QUERY_META) != 0 && meta_len == QUERY_META_LEN {
            query_meta = Some(QueryMeta::unpack(&buf[pos..end])?);
        }
        pos = end;
    }

    let mut cur = align64(pos)?;
    let mut columns = Vec::with_capacity(n_cols);

    for (m, name) in metas.into_iter().zip(names.into_iter()) {
        let expected_len = n_rows
            .checked_mul(m.dtype.elem_size())
            .ok_or_else(|| ActobaseError::WireFormat("column byte size overflow".into()))?;
        if m.data_len != expected_len {
            return Err(ActobaseError::WireFormat(format!(
                "column '{name}' data_len {} != expected {expected_len}",
                m.data_len
            )));
        }
        let data_end = cur
            .checked_add(m.data_len)
            .ok_or_else(|| ActobaseError::WireFormat("data offset overflow".into()))?;
        if data_end > buf.len() {
            return Err(ActobaseError::WireFormat("truncated column data".into()));
        }
        let data = &buf[cur..data_end];
        cur = align64(data_end)?;

        let mut dict = Vec::new();
        if m.dtype == DType::DictStr && m.dict_len > 0 {
            let offs_bytes = m
                .dict_len
                .checked_add(1)
                .and_then(|v| v.checked_mul(4))
                .ok_or_else(|| ActobaseError::WireFormat("dict offset table overflow".into()))?;
            let offs_end = cur
                .checked_add(offs_bytes)
                .ok_or_else(|| ActobaseError::WireFormat("dict table overflow".into()))?;
            if offs_end > buf.len() {
                return Err(ActobaseError::WireFormat("truncated dict offsets".into()));
            }
            let blob_len =
                u32::from_le_bytes(buf[offs_end - 4..offs_end].try_into().unwrap()) as usize;
            let dict_end = offs_end
                .checked_add(blob_len)
                .ok_or_else(|| ActobaseError::WireFormat("dict blob overflow".into()))?;
            if dict_end > buf.len() {
                return Err(ActobaseError::WireFormat("truncated dict blob".into()));
            }
            dict.reserve(m.dict_len);
            let mut prev = u32::from_le_bytes(buf[cur..cur + 4].try_into().unwrap()) as usize;
            if prev != 0 {
                return Err(ActobaseError::WireFormat("dict offsets[0] must be 0".into()));
            }
            for i in 0..m.dict_len {
                let o_pos = cur + (i + 1) * 4;
                let next = u32::from_le_bytes(buf[o_pos..o_pos + 4].try_into().unwrap()) as usize;
                if next < prev || next > blob_len {
                    return Err(ActobaseError::WireFormat("non-monotonic dict offset".into()));
                }
                let s = std::str::from_utf8(&buf[offs_end + prev..offs_end + next])
                    .map_err(|_| ActobaseError::WireFormat("invalid UTF-8 dict entry".into()))?;
                dict.push(s);
                prev = next;
            }
            cur = align64(dict_end)?;
            for r in 0..n_rows {
                let c = u32::from_le_bytes(data[r * 4..r * 4 + 4].try_into().unwrap()) as usize;
                if c >= dict.len() {
                    return Err(ActobaseError::WireFormat("dict code out of range".into()));
                }
            }
        } else if m.dtype == DType::DictStr && n_rows > 0 {
            return Err(ActobaseError::WireFormat(
                "dict_str column has rows but empty dictionary".into(),
            ));
        }

        let validity = if (m.col_flags & COL_FLAG_VALIDITY) != 0 {
            let vlen = n_rows.div_ceil(8);
            let v_end = cur
                .checked_add(vlen)
                .ok_or_else(|| ActobaseError::WireFormat("validity overflow".into()))?;
            if v_end > buf.len() {
                return Err(ActobaseError::WireFormat("truncated validity bitmap".into()));
            }
            let vslice = &buf[cur..v_end];
            cur = align64(v_end)?;
            Some(vslice)
        } else {
            None
        };

        columns.push(ColumnView {
            name,
            dtype: m.dtype,
            n_rows,
            data,
            dict,
            validity,
        });
    }

    Ok(WireBatchView {
        schema_hash,
        n_rows,
        flags,
        columns,
        query_meta,
    })
}
