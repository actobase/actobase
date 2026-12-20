package actobase

import (
	"encoding/binary"
	"errors"
	"fmt"
	"math"
	"math/bits"
	"strings"
	"unicode/utf8"
)

const (
	Magic   = "ACW1"
	Version = 1

	FlagColumnar     uint8 = 0x00
	FlagRowStruct    uint8 = 0x01
	FlagHasValidity  uint8 = 0x02
	FlagHasColNames  uint8 = 0x04
	FlagHasQueryMeta uint8 = 0x08

	ColFlagValidity uint8 = 0x01

	headerLen    = 32
	colMetaLen   = 16
	queryMetaLen = 64
	maxCols      = 4096
	maxFrameLen  = 512 * 1024 * 1024
)

// DType identifies an ACTOWIRE v1 column element type.
type DType uint8

const (
	DTypeI32      DType = 0
	DTypeI64      DType = 1
	DTypeU32      DType = 2
	DTypeU64      DType = 3
	DTypeF64      DType = 4
	DTypeBool     DType = 5
	DTypeDate32   DType = 6
	DTypeDictStr  DType = 7
	DTypeRel      DType = 8
	DTypeBitmap64 DType = 9
)

func (d DType) String() string {
	switch d {
	case DTypeI32:
		return "i32"
	case DTypeI64:
		return "i64"
	case DTypeU32:
		return "u32"
	case DTypeU64:
		return "u64"
	case DTypeF64:
		return "f64"
	case DTypeBool:
		return "bool"
	case DTypeDate32:
		return "date32"
	case DTypeDictStr:
		return "dict_str"
	case DTypeRel:
		return "rel"
	case DTypeBitmap64:
		return "bitmap64"
	default:
		return fmt.Sprintf("unknown(%d)", uint8(d))
	}
}

func (d DType) ElemSize() (int, error) {
	switch d {
	case DTypeBool:
		return 1, nil
	case DTypeI32, DTypeU32, DTypeDate32, DTypeDictStr, DTypeRel:
		return 4, nil
	case DTypeI64, DTypeU64, DTypeF64, DTypeBitmap64:
		return 8, nil
	default:
		return 0, fmt.Errorf("unknown dtype id: %d", uint8(d))
	}
}

func align64(n int) (int, error) {
	if n < 0 || n > maxFrameLen {
		return 0, errors.New("frame offset overflow")
	}
	return (n + 63) &^ 63, nil
}

// QueryMeta represents the optional 64-byte binary metadata block.
type QueryMeta struct {
	TotalGroups uint64
	ResultNRows uint64
	ChecksumF64 float64
	ChecksumI64 int64
	ExecMS      float64
	WallMS      float64
	CompileMS   float64
	CacheHit    bool
	Status      uint8
}

func (qm QueryMeta) Pack() [queryMetaLen]byte {
	var out [queryMetaLen]byte
	binary.LittleEndian.PutUint64(out[0:8], qm.TotalGroups)
	binary.LittleEndian.PutUint64(out[8:16], qm.ResultNRows)
	binary.LittleEndian.PutUint64(out[16:24], math.Float64bits(qm.ChecksumF64))
	binary.LittleEndian.PutUint64(out[24:32], uint64(qm.ChecksumI64))
	binary.LittleEndian.PutUint64(out[32:40], math.Float64bits(qm.ExecMS))
	binary.LittleEndian.PutUint64(out[40:48], math.Float64bits(qm.WallMS))
	binary.LittleEndian.PutUint64(out[48:56], math.Float64bits(qm.CompileMS))
	if qm.CacheHit {
		out[56] = 1
	}
	out[57] = qm.Status
	return out
}

func unpackQueryMeta(b []byte) (QueryMeta, error) {
	if len(b) != queryMetaLen {
		return QueryMeta{}, errors.New("invalid QueryMeta length")
	}
	return QueryMeta{
		TotalGroups: binary.LittleEndian.Uint64(b[0:8]),
		ResultNRows: binary.LittleEndian.Uint64(b[8:16]),
		ChecksumF64: math.Float64frombits(binary.LittleEndian.Uint64(b[16:24])),
		ChecksumI64: int64(binary.LittleEndian.Uint64(b[24:32])),
		ExecMS:      math.Float64frombits(binary.LittleEndian.Uint64(b[32:40])),
		WallMS:      math.Float64frombits(binary.LittleEndian.Uint64(b[40:48])),
		CompileMS:   math.Float64frombits(binary.LittleEndian.Uint64(b[48:56])),
		CacheHit:    b[56] != 0,
		Status:      b[57],
	}, nil
}

// ColumnSpec describes a column name and dtype for schema hashing.
type ColumnSpec struct {
	Name  string
	DType DType
}

// ColumnInput carries typed data for encoding an ACTOWIRE v1 column.
type ColumnInput struct {
	Name     string
	DType    DType
	I32      []int32
	I64      []int64
	U32      []uint32
	U64      []uint64
	F64      []float64
	Bool     []uint8
	Dict     []string
	Validity []uint8
}

func (c ColumnInput) rowCount() int {
	switch c.DType {
	case DTypeI32, DTypeDate32:
		return len(c.I32)
	case DTypeI64:
		return len(c.I64)
	case DTypeU32, DTypeRel, DTypeDictStr:
		return len(c.U32)
	case DTypeU64, DTypeBitmap64:
		return len(c.U64)
	case DTypeF64:
		return len(c.F64)
	case DTypeBool:
		return len(c.Bool)
	default:
		return 0
	}
}

// ColumnView is a borrowed view of a decoded ACTOWIRE v1 column.
type ColumnView struct {
	Name     string
	DType    DType
	NRows    int
	Data     []byte
	Dict     []string
	Validity []byte
}

func (c ColumnView) IsValid(row int) bool {
	if row < 0 || row >= c.NRows {
		return false
	}
	if len(c.Validity) == 0 {
		return true
	}
	return ((c.Validity[row>>3] >> uint(row&7)) & 1) != 0
}

func (c ColumnView) GetI32(row int) (int32, error) {
	if (c.DType != DTypeI32 && c.DType != DTypeDate32) || row < 0 || row >= c.NRows {
		return 0, errors.New("invalid i32 access")
	}
	o := row * 4
	return int32(binary.LittleEndian.Uint32(c.Data[o : o+4])), nil
}

func (c ColumnView) GetI64(row int) (int64, error) {
	if c.DType != DTypeI64 || row < 0 || row >= c.NRows {
		return 0, errors.New("invalid i64 access")
	}
	o := row * 8
	return int64(binary.LittleEndian.Uint64(c.Data[o : o+8])), nil
}

func (c ColumnView) GetU32(row int) (uint32, error) {
	if (c.DType != DTypeU32 && c.DType != DTypeRel && c.DType != DTypeDictStr) || row < 0 || row >= c.NRows {
		return 0, errors.New("invalid u32 access")
	}
	o := row * 4
	return binary.LittleEndian.Uint32(c.Data[o : o+4]), nil
}

func (c ColumnView) GetU64(row int) (uint64, error) {
	if (c.DType != DTypeU64 && c.DType != DTypeBitmap64) || row < 0 || row >= c.NRows {
		return 0, errors.New("invalid u64 access")
	}
	o := row * 8
	return binary.LittleEndian.Uint64(c.Data[o : o+8]), nil
}

func (c ColumnView) GetF64(row int) (float64, error) {
	if c.DType != DTypeF64 || row < 0 || row >= c.NRows {
		return 0, errors.New("invalid f64 access")
	}
	o := row * 8
	return math.Float64frombits(binary.LittleEndian.Uint64(c.Data[o : o+8])), nil
}

func (c ColumnView) GetBool(row int) (bool, error) {
	if c.DType != DTypeBool || row < 0 || row >= c.NRows {
		return false, errors.New("invalid bool access")
	}
	return c.Data[row] != 0, nil
}

func (c ColumnView) GetDictStr(row int) (string, error) {
	if c.DType != DTypeDictStr || row < 0 || row >= c.NRows {
		return "", errors.New("invalid dict_str access")
	}
	code := binary.LittleEndian.Uint32(c.Data[row*4 : row*4+4])
	if int(code) >= len(c.Dict) {
		return "", errors.New("dict code out of range")
	}
	return c.Dict[code], nil
}

// WireBatch holds a decoded ACTOWIRE v1 columnar batch.
type WireBatch struct {
	SchemaHash uint64
	NRows      int
	Flags      uint8
	Columns    []ColumnView
	QueryMeta  *QueryMeta
}

func (b *WireBatch) Column(name string) (ColumnView, bool) {
	for _, c := range b.Columns {
		if c.Name == name {
			return c, true
		}
	}
	return ColumnView{}, false
}

// RFC 7693 BLAKE2b-64 (unkeyed, 8-byte little-endian digest)
var blake2bIV = [8]uint64{
	0x6a09e667f3bcc908, 0xbb67ae8584caa73b, 0x3c6ef372fe94f82b, 0xa54ff53a5f1d36f1,
	0x510e527fade682d1, 0x9b05688c2b3e6c1f, 0x1f83d9abfb41bd6b, 0x5be0cd19137e2179,
}

var blake2bSigma = [10][16]int{
	{0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15},
	{14, 10, 4, 8, 9, 15, 13, 6, 1, 12, 0, 2, 11, 7, 5, 3},
	{11, 8, 12, 0, 5, 2, 15, 13, 10, 14, 3, 6, 7, 1, 9, 4},
	{7, 9, 3, 1, 13, 12, 11, 14, 2, 6, 5, 10, 4, 0, 15, 8},
	{9, 0, 5, 7, 2, 4, 10, 15, 14, 1, 11, 12, 6, 8, 3, 13},
	{2, 12, 6, 10, 0, 11, 8, 3, 4, 13, 7, 5, 15, 14, 1, 9},
	{12, 5, 1, 15, 14, 13, 4, 10, 0, 7, 6, 3, 9, 2, 8, 11},
	{13, 11, 7, 14, 12, 1, 3, 9, 5, 0, 15, 4, 8, 6, 2, 10},
	{6, 15, 14, 9, 11, 3, 0, 8, 12, 2, 13, 7, 1, 4, 10, 5},
	{10, 2, 8, 4, 7, 6, 1, 5, 15, 11, 9, 14, 3, 12, 13, 0},
}

func blake2bG(v *[16]uint64, a, b, c, d int, x, y uint64) {
	v[a] = v[a] + v[b] + x
	v[d] = bits.RotateLeft64(v[d]^v[a], -32)
	v[c] = v[c] + v[d]
	v[b] = bits.RotateLeft64(v[b]^v[c], -24)
	v[a] = v[a] + v[b] + y
	v[d] = bits.RotateLeft64(v[d]^v[a], -16)
	v[c] = v[c] + v[d]
	v[b] = bits.RotateLeft64(v[b]^v[c], -63)
}

func blake2bCompress(h *[8]uint64, blk *[128]byte, t uint64, last bool) {
	var m [16]uint64
	for i := 0; i < 16; i++ {
		m[i] = binary.LittleEndian.Uint64(blk[i*8 : i*8+8])
	}
	var v [16]uint64
	copy(v[:8], h[:])
	copy(v[8:], blake2bIV[:])
	v[12] ^= t
	if last {
		v[14] = ^v[14]
	}
	for r := 0; r < 12; r++ {
		s := &blake2bSigma[r%10]
		blake2bG(&v, 0, 4, 8, 12, m[s[0]], m[s[1]])
		blake2bG(&v, 1, 5, 9, 13, m[s[2]], m[s[3]])
		blake2bG(&v, 2, 6, 10, 14, m[s[4]], m[s[5]])
		blake2bG(&v, 3, 7, 11, 15, m[s[6]], m[s[7]])
		blake2bG(&v, 0, 5, 10, 15, m[s[8]], m[s[9]])
		blake2bG(&v, 1, 6, 11, 12, m[s[10]], m[s[11]])
		blake2bG(&v, 2, 7, 8, 13, m[s[12]], m[s[13]])
		blake2bG(&v, 3, 4, 9, 14, m[s[14]], m[s[15]])
	}
	for i := 0; i < 8; i++ {
		h[i] ^= v[i] ^ v[i+8]
	}
}

// Blake2b64 computes the unkeyed 64-bit BLAKE2b digest as a little-endian uint64.
func Blake2b64(data []byte) uint64 {
	h := blake2bIV
	h[0] ^= 0x01010008
	off := 0
	var t uint64
	for len(data)-off > 128 {
		var blk [128]byte
		copy(blk[:], data[off:off+128])
		t += 128
		blake2bCompress(&h, &blk, t, false)
		off += 128
	}
	var lastBlk [128]byte
	rem := len(data) - off
	copy(lastBlk[:rem], data[off:])
	t += uint64(rem)
	blake2bCompress(&h, &lastBlk, t, true)
	return h[0]
}

// SchemaHash computes the deterministic ACTOWIRE schema hash for column specs.
func SchemaHash(specs []ColumnSpec) uint64 {
	var b strings.Builder
	for _, s := range specs {
		b.WriteString(s.Name)
		b.WriteByte(':')
		b.WriteString(s.DType.String())
		b.WriteByte(';')
	}
	return Blake2b64([]byte(b.String()))
}

// EncodeColumnar encodes columns into an aligned ACTOWIRE v1 columnar frame.
func EncodeColumnar(cols []ColumnInput, qm *QueryMeta, explicitHash *uint64) ([]byte, error) {
	if len(cols) > maxCols {
		return nil, errors.New("too many columns")
	}
	nRows := 0
	if len(cols) > 0 {
		nRows = cols[0].rowCount()
	}

	flags := FlagColumnar | FlagHasColNames
	namesTotal := 0
	specs := make([]ColumnSpec, len(cols))
	for i, c := range cols {
		if c.rowCount() != nRows {
			return nil, fmt.Errorf("column %q row count %d != %d", c.Name, c.rowCount(), nRows)
		}
		if len(c.Name) > 65535 {
			return nil, errors.New("column name too long")
		}
		if c.Validity != nil {
			if len(c.Validity) != nRows {
				return nil, fmt.Errorf("column %q validity len %d != %d", c.Name, len(c.Validity), nRows)
			}
			flags |= FlagHasValidity
		}
		namesTotal += len(c.Name)
		specs[i] = ColumnSpec{Name: c.Name, DType: c.DType}
	}

	var sh uint64
	if explicitHash != nil {
		sh = *explicitHash
	} else {
		sh = SchemaHash(specs)
	}

	var metaBytes [queryMetaLen]byte
	metaLen := 0
	if qm != nil {
		flags |= FlagHasQueryMeta
		metaBytes = qm.Pack()
		metaLen = queryMetaLen
	}

	type colPlan struct {
		colFlags uint8
		dataLen  int
		dataOff  int
		dictLen  uint32
		dictOff  int
		dictBlob []byte
		valOff   int
		valBlob  []byte
	}
	plans := make([]colPlan, len(cols))
	cur, err := align64(headerLen + len(cols)*colMetaLen + namesTotal + metaLen)
	if err != nil {
		return nil, err
	}

	for i, c := range cols {
		es, err := c.DType.ElemSize()
		if err != nil {
			return nil, err
		}
		dataLen := nRows * es
		dataOff := cur
		cur, err = align64(cur + dataLen)
		if err != nil {
			return nil, err
		}

		p := colPlan{dataLen: dataLen, dataOff: dataOff}
		if c.DType == DTypeDictStr && len(c.Dict) > 0 {
			for _, code := range c.U32 {
				if int(code) >= len(c.Dict) {
					return nil, errors.New("dict code out of bounds")
				}
			}
			p.dictLen = uint32(len(c.Dict))
			offsBytes := (len(c.Dict) + 1) * 4
			totalStr := 0
			for _, s := range c.Dict {
				totalStr += len(s)
			}
			p.dictBlob = make([]byte, offsBytes+totalStr)
			pos := 0
			for j, s := range c.Dict {
				copy(p.dictBlob[offsBytes+pos:], s)
				pos += len(s)
				binary.LittleEndian.PutUint32(p.dictBlob[(j+1)*4:(j+2)*4], uint32(pos))
			}
			p.dictOff = cur
			cur, err = align64(cur + len(p.dictBlob))
			if err != nil {
				return nil, err
			}
		} else if c.DType == DTypeDictStr && nRows > 0 {
			return nil, errors.New("empty dictionary for non-empty dict_str column")
		}

		if c.Validity != nil {
			p.colFlags |= ColFlagValidity
			vlen := (nRows + 7) / 8
			p.valBlob = make([]byte, vlen)
			for r, b := range c.Validity {
				if b != 0 {
					p.valBlob[r>>3] |= 1 << uint(r&7)
				}
			}
			p.valOff = cur
			cur, err = align64(cur + vlen)
			if err != nil {
				return nil, err
			}
		}
		plans[i] = p
	}

	out := make([]byte, cur)
	copy(out[0:4], Magic)
	out[4] = Version
	out[5] = flags
	binary.LittleEndian.PutUint64(out[8:16], sh)
	binary.LittleEndian.PutUint64(out[16:24], uint64(nRows))
	binary.LittleEndian.PutUint32(out[24:28], uint32(len(cols)))
	binary.LittleEndian.PutUint32(out[28:32], uint32(metaLen))

	pos := headerLen
	for i, c := range cols {
		p := plans[i]
		out[pos] = uint8(c.DType)
		out[pos+1] = p.colFlags
		binary.LittleEndian.PutUint16(out[pos+2:pos+4], uint16(len(c.Name)))
		binary.LittleEndian.PutUint32(out[pos+4:pos+8], p.dictLen)
		binary.LittleEndian.PutUint64(out[pos+8:pos+16], uint64(p.dataLen))
		pos += colMetaLen
	}
	for _, c := range cols {
		copy(out[pos:], c.Name)
		pos += len(c.Name)
	}
	if metaLen > 0 {
		copy(out[pos:pos+metaLen], metaBytes[:])
	}

	for i, c := range cols {
		p := plans[i]
		dst := out[p.dataOff : p.dataOff+p.dataLen]
		switch c.DType {
		case DTypeI32, DTypeDate32:
			for r, v := range c.I32 {
				binary.LittleEndian.PutUint32(dst[r*4:r*4+4], uint32(v))
			}
		case DTypeI64:
			for r, v := range c.I64 {
				binary.LittleEndian.PutUint64(dst[r*8:r*8+8], uint64(v))
			}
		case DTypeU32, DTypeRel, DTypeDictStr:
			for r, v := range c.U32 {
				binary.LittleEndian.PutUint32(dst[r*4:r*4+4], v)
			}
		case DTypeU64, DTypeBitmap64:
			for r, v := range c.U64 {
				binary.LittleEndian.PutUint64(dst[r*8:r*8+8], v)
			}
		case DTypeF64:
			for r, v := range c.F64 {
				binary.LittleEndian.PutUint64(dst[r*8:r*8+8], math.Float64bits(v))
			}
		case DTypeBool:
			for r, v := range c.Bool {
				if v != 0 {
					dst[r] = 1
				}
			}
		}
		if len(p.dictBlob) > 0 {
			copy(out[p.dictOff:], p.dictBlob)
		}
		if len(p.valBlob) > 0 {
			copy(out[p.valOff:], p.valBlob)
		}
	}

	return out, nil
}

// DecodeColumnar decodes an ACTOWIRE v1 columnar frame with strict bounds checks.
func DecodeColumnar(buf []byte) (*WireBatch, error) {
	if len(buf) < headerLen {
		return nil, errors.New("frame truncated before header")
	}
	if len(buf) > maxFrameLen {
		return nil, errors.New("frame exceeds max size")
	}
	if string(buf[0:4]) != Magic {
		return nil, errors.New("invalid ACW1 magic")
	}
	if buf[4] != Version {
		return nil, fmt.Errorf("unsupported ACW1 version: %d", buf[4])
	}
	flags := buf[5]
	if (flags & FlagRowStruct) != 0 {
		return nil, errors.New("row-struct frames are not supported")
	}
	sh := binary.LittleEndian.Uint64(buf[8:16])
	nRowsU64 := binary.LittleEndian.Uint64(buf[16:24])
	nCols := int(binary.LittleEndian.Uint32(buf[24:28]))
	metaLen := int(binary.LittleEndian.Uint32(buf[28:32]))
	if nCols > maxCols {
		return nil, errors.New("too many columns")
	}
	if nRowsU64 > uint64(maxFrameLen) {
		return nil, errors.New("n_rows exceeds limit")
	}
	nRows := int(nRowsU64)

	metasEnd := headerLen + nCols*colMetaLen
	if metasEnd > len(buf) {
		return nil, errors.New("truncated column metadata")
	}
	type rawMeta struct {
		dtype    DType
		colFlags uint8
		nameLen  int
		dictLen  int
		dataLen  int
	}
	metas := make([]rawMeta, nCols)
	pos := headerLen
	for i := 0; i < nCols; i++ {
		dt := DType(buf[pos])
		if _, err := dt.ElemSize(); err != nil {
			return nil, err
		}
		dl64 := binary.LittleEndian.Uint64(buf[pos+8 : pos+16])
		if dl64 > uint64(maxFrameLen) {
			return nil, errors.New("data_len exceeds limit")
		}
		metas[i] = rawMeta{
			dtype:    dt,
			colFlags: buf[pos+1],
			nameLen:  int(binary.LittleEndian.Uint16(buf[pos+2 : pos+4])),
			dictLen:  int(binary.LittleEndian.Uint32(buf[pos+4 : pos+8])),
			dataLen:  int(dl64),
		}
		pos += colMetaLen
	}

	hasNames := (flags & FlagHasColNames) != 0
	names := make([]string, nCols)
	for i, m := range metas {
		if hasNames && m.nameLen > 0 {
			if pos+m.nameLen > len(buf) {
				return nil, errors.New("truncated column name")
			}
			s := buf[pos : pos+m.nameLen]
			if !utf8.Valid(s) {
				return nil, errors.New("invalid UTF-8 column name")
			}
			names[i] = string(s)
			pos += m.nameLen
		} else {
			names[i] = fmt.Sprintf("c%d", i)
		}
	}

	var qm *QueryMeta
	if metaLen > 0 {
		if pos+metaLen > len(buf) {
			return nil, errors.New("truncated QueryMeta")
		}
		if (flags&FlagHasQueryMeta) != 0 && metaLen == queryMetaLen {
			parsed, err := unpackQueryMeta(buf[pos : pos+metaLen])
			if err != nil {
				return nil, err
			}
			qm = &parsed
		}
		pos += metaLen
	}

	cur, err := align64(pos)
	if err != nil {
		return nil, err
	}
	cols := make([]ColumnView, nCols)
	for i, m := range metas {
		es, _ := m.dtype.ElemSize()
		expected := nRows * es
		if m.dataLen != expected {
			return nil, fmt.Errorf("column %q data_len %d != expected %d", names[i], m.dataLen, expected)
		}
		if cur+m.dataLen > len(buf) {
			return nil, errors.New("truncated column data")
		}
		data := buf[cur : cur+m.dataLen]
		cur, err = align64(cur + m.dataLen)
		if err != nil {
			return nil, err
		}

		var dict []string
		if m.dtype == DTypeDictStr && m.dictLen > 0 {
			offsBytes := (m.dictLen + 1) * 4
			if offsBytes < 0 || cur+offsBytes > len(buf) {
				return nil, errors.New("truncated dict offsets")
			}
			blobLen := int(binary.LittleEndian.Uint32(buf[cur+offsBytes-4 : cur+offsBytes]))
			blobStart := cur + offsBytes
			if blobLen < 0 || blobStart+blobLen > len(buf) {
				return nil, errors.New("truncated dict blob")
			}
			prev := int(binary.LittleEndian.Uint32(buf[cur : cur+4]))
			if prev != 0 {
				return nil, errors.New("dict offsets[0] must be 0")
			}
			dict = make([]string, m.dictLen)
			for j := 0; j < m.dictLen; j++ {
				next := int(binary.LittleEndian.Uint32(buf[cur+(j+1)*4 : cur+(j+2)*4]))
				if next < prev || next > blobLen {
					return nil, errors.New("non-monotonic dict offset")
				}
				entry := buf[blobStart+prev : blobStart+next]
				if !utf8.Valid(entry) {
					return nil, errors.New("invalid UTF-8 dict entry")
				}
				dict[j] = string(entry)
				prev = next
			}
			cur, err = align64(blobStart + blobLen)
			if err != nil {
				return nil, err
			}
			for r := 0; r < nRows; r++ {
				code := int(binary.LittleEndian.Uint32(data[r*4 : r*4+4]))
				if code >= len(dict) {
					return nil, errors.New("dict code out of range")
				}
			}
		} else if m.dtype == DTypeDictStr && nRows > 0 {
			return nil, errors.New("dict_str has rows but empty dictionary")
		}

		var validity []byte
		if (m.colFlags & ColFlagValidity) != 0 {
			vlen := (nRows + 7) / 8
			if cur+vlen > len(buf) {
				return nil, errors.New("truncated validity bitmap")
			}
			validity = buf[cur : cur+vlen]
			cur, err = align64(cur + vlen)
			if err != nil {
				return nil, err
			}
		}

		cols[i] = ColumnView{
			Name:     names[i],
			DType:    m.dtype,
			NRows:    nRows,
			Data:     data,
			Dict:     dict,
			Validity: validity,
		}
	}

	return &WireBatch{
		SchemaHash: sh,
		NRows:      nRows,
		Flags:      flags,
		Columns:    cols,
		QueryMeta:  qm,
	}, nil
}
