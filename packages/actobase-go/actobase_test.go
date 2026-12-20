package actobase

import (
	"math"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestACW1RoundtripAndValidity(t *testing.T) {
	qm := &QueryMeta{
		TotalGroups: 4,
		ResultNRows: 5,
		ChecksumF64: 12.5,
		ChecksumI64: -9,
		ExecMS:      0.3,
		WallMS:      0.8,
		CompileMS:   0.1,
		CacheHit:    true,
		Status:      0,
	}
	mask := []uint8{1, 0, 1, 1, 0}
	frame, err := EncodeColumnar([]ColumnInput{
		{Name: "id", DType: DTypeI64, I64: []int64{10, -20, 30, 40, 50}},
		{Name: "cnt", DType: DTypeI32, I32: []int32{1, 2, 3, 4, 5}},
		{Name: "u32c", DType: DTypeU32, U32: []uint32{7, 8, 9, 10, 11}},
		{Name: "u64c", DType: DTypeU64, U64: []uint64{100, 200, 300, 400, 500}},
		{Name: "val", DType: DTypeF64, F64: []float64{1.5, -2.25, 3.75, 0.0, 99.125}, Validity: mask},
		{Name: "flag", DType: DTypeBool, Bool: []uint8{1, 0, 1, 0, 1}},
		{Name: "region", DType: DTypeDictStr, U32: []uint32{0, 1, 0, 2, 1}, Dict: []string{"eu", "us", "ap"}, Validity: mask},
	}, qm, nil)
	if err != nil {
		t.Fatalf("EncodeColumnar failed: %v", err)
	}
	batch, err := DecodeColumnar(frame)
	if err != nil {
		t.Fatalf("DecodeColumnar failed: %v", err)
	}
	if batch.NRows != 5 || len(batch.Columns) != 7 {
		t.Fatalf("unexpected shape: rows=%d cols=%d", batch.NRows, len(batch.Columns))
	}
	wantHash := SchemaHash([]ColumnSpec{
		{"id", DTypeI64}, {"cnt", DTypeI32}, {"u32c", DTypeU32}, {"u64c", DTypeU64},
		{"val", DTypeF64}, {"flag", DTypeBool}, {"region", DTypeDictStr},
	})
	if batch.SchemaHash != wantHash {
		t.Fatalf("schema hash mismatch: got=%x want=%x", batch.SchemaHash, wantHash)
	}
	if batch.QueryMeta == nil || *batch.QueryMeta != *qm {
		t.Fatalf("query meta mismatch")
	}
	vc, _ := batch.Column("val")
	if !vc.IsValid(0) || vc.IsValid(1) {
		t.Fatalf("validity mismatch")
	}
	v4, _ := vc.GetF64(4)
	if math.Abs(v4-99.125) > 1e-12 {
		t.Fatalf("val[4]=%v", v4)
	}
	rc, _ := batch.Column("region")
	s3, err := rc.GetDictStr(3)
	if err != nil || s3 != "ap" {
		t.Fatalf("region[3]=%q err=%v", s3, err)
	}
}

func TestRejectsMalformedFrames(t *testing.T) {
	if _, err := DecodeColumnar(nil); err == nil {
		t.Fatal("expected error for empty input")
	}
	if _, err := DecodeColumnar([]byte("NOPE")); err == nil {
		t.Fatal("expected error for bad magic")
	}
	frame, err := EncodeColumnar([]ColumnInput{{Name: "x", DType: DTypeI32, I32: []int32{1, 2}}}, nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := DecodeColumnar(frame[:68]); err == nil {
		t.Fatal("expected error for truncated payload")
	}
	frame[5] |= FlagRowStruct
	if _, err := DecodeColumnar(frame); err == nil {
		t.Fatal("expected error for row-struct flag")
	}
}

func TestClientSecurityAndLoopback(t *testing.T) {
	if _, err := NewClient(ClientConfig{APIURL: "http://example.com", APIKey: "k", ProjectID: "p1"}); err == nil {
		t.Fatal("expected error for non-loopback plain HTTP")
	}
	if _, err := NewClient(ClientConfig{APIURL: "http://127.0.0.1:9999", APIKey: "k\r\nX: 1", ProjectID: "p1"}); err == nil {
		t.Fatal("expected error for CRLF in API key")
	}

	frame, err := EncodeColumnar([]ColumnInput{{Name: "k", DType: DTypeI64, I64: []int64{11, 22, 33}}}, nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/v1/query" {
			w.Header().Set("Content-Type", "application/vnd.actobase.wire+binary")
			_, _ = w.Write(frame)
			return
		}
		if r.URL.Path == "/console/api/proj_go/auto-import" {
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"status":"ok"}`))
			return
		}
		http.NotFound(w, r)
	}))
	defer srv.Close()

	c, err := NewClient(ClientConfig{APIURL: srv.URL, APIKey: "ak_go", ProjectID: "proj_go"})
	if err != nil {
		t.Fatal(err)
	}
	cu, err := c.ConsoleURL()
	if err != nil || !strings.HasSuffix(cu, "/console/proj_go") {
		t.Fatalf("unexpected console URL: %q %v", cu, err)
	}
	batch, err := c.QueryWire("SELECT k FROM t")
	if err != nil {
		t.Fatal(err)
	}
	kc, _ := batch.Column("k")
	v2, _ := kc.GetI64(2)
	if v2 != 33 {
		t.Fatalf("k[2]=%d want 33", v2)
	}
	if _, err := c.AutoImport("events", FormatCSV, ModeMerge, "a,b\n1,2\n"); err != nil {
		t.Fatal(err)
	}
	big := strings.Repeat("a", maxAutoImportBytes+10)
	if _, err := c.AutoImport("events", FormatCSV, ModeMerge, big); err == nil {
		t.Fatal("expected error for oversized auto-import payload")
	}
}
