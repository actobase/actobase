use actobase::{
    decode_columnar, encode_columnar, schema_hash, ActobaseClient, ClientConfig, ColumnData,
    DType, ImportFormat, ImportMode, QueryMeta,
};
use std::io::{Read, Write};
use std::net::TcpListener;
use std::thread;

#[test]
fn acw1_roundtrip_all_dtypes_and_validity() {
    let qm = QueryMeta {
        total_groups: 7,
        result_n_rows: 5,
        checksum_f64: 123.5,
        checksum_i64: -42,
        exec_ms: 0.42,
        wall_ms: 0.91,
        compile_ms: 0.12,
        cache_hit: true,
        status: 0,
    };
    let mask = [1u8, 0, 1, 1, 0];
    let frame = encode_columnar(
        &[
            ("id", ColumnData::I64(vec![10, -20, 30, 40, 50]), None),
            ("cnt", ColumnData::I32(vec![1, 2, 3, 4, 5]), None),
            ("u32c", ColumnData::U32(vec![7, 8, 9, 10, 11]), None),
            ("u64c", ColumnData::U64(vec![100, 200, 300, 400, 500]), None),
            (
                "val",
                ColumnData::F64(vec![1.5, -2.25, 3.75, 0.0, 99.125]),
                Some(&mask),
            ),
            ("flag", ColumnData::Bool(vec![1, 0, 1, 0, 1]), None),
            (
                "region",
                ColumnData::dict_from_strings(&["eu", "us", "eu", "ap", "us"]),
                Some(&mask),
            ),
        ],
        Some(&qm),
        None,
    )
    .expect("encode should succeed");

    assert_eq!(&frame[0..4], b"ACW1");
    let view = decode_columnar(&frame).expect("decode should succeed");
    assert_eq!(view.n_rows, 5);
    assert_eq!(view.columns.len(), 7);
    assert_eq!(
        view.schema_hash,
        schema_hash(&[
            ("id", DType::I64),
            ("cnt", DType::I32),
            ("u32c", DType::U32),
            ("u64c", DType::U64),
            ("val", DType::F64),
            ("flag", DType::Bool),
            ("region", DType::DictStr),
        ])
    );
    assert_eq!(view.query_meta, Some(qm));
    let id_col = view.column("id").unwrap();
    assert_eq!(id_col.get_i64(1).unwrap(), -20);
    assert_eq!(id_col.as_i64_slice().unwrap(), &[10, -20, 30, 40, 50]);
    let val_col = view.column("val").unwrap();
    assert!(val_col.is_valid(0));
    assert!(!val_col.is_valid(1));
    assert!((val_col.get_f64(4).unwrap() - 99.125).abs() < 1e-12);
    let reg = view.column("region").unwrap();
    assert_eq!(reg.get_dict_str(0).unwrap(), "eu");
    assert_eq!(reg.get_dict_str(3).unwrap(), "ap");
    assert!(!reg.is_valid(4));
}

#[test]
fn rejects_malformed_frames_and_row_struct() {
    assert!(decode_columnar(b"").is_err());
    assert!(decode_columnar(b"BAD!").is_err());
    let mut bad = encode_columnar(&[("x", ColumnData::I32(vec![1, 2]), None)], None, None).unwrap();
    // Truncated inside column data payload (64B aligned header + 8B i32 payload = 72B min)
    assert!(decode_columnar(&bad[..68]).is_err());
    // Row struct flag rejected
    bad[5] |= 0x01;
    assert!(decode_columnar(&bad).is_err());
}

fn read_full_http_request(sock: &mut std::net::TcpStream) -> Vec<u8> {
    let mut buf = Vec::new();
    let mut chunk = [0u8; 2048];
    loop {
        let n = sock.read(&mut chunk).unwrap();
        if n == 0 {
            break;
        }
        buf.extend_from_slice(&chunk[..n]);
        if let Some(pos) = buf.windows(4).position(|w| w == b"\r\n\r\n") {
            let hdrs = String::from_utf8_lossy(&buf[..pos]);
            let cl = hdrs
                .lines()
                .find_map(|l| {
                    let (k, v) = l.split_once(':')?;
                    if k.trim().eq_ignore_ascii_case("content-length") {
                        v.trim().parse::<usize>().ok()
                    } else {
                        None
                    }
                })
                .unwrap_or(0);
            if buf.len() >= pos + 4 + cl {
                break;
            }
        }
    }
    buf
}

#[test]
fn client_security_and_loopback_wire_query() {
    // Plaintext non-loopback rejected
    let bad_cfg = ClientConfig::new("http://example.com", "k", "proj1");
    assert!(ActobaseClient::new(bad_cfg).is_err());

    // CRLF header injection rejected
    let crlf_cfg = ClientConfig::new("http://127.0.0.1:9999", "k\r\nX-Bad: 1", "proj1");
    assert!(ActobaseClient::new(crlf_cfg).is_err());

    let frame = encode_columnar(
        &[("k", ColumnData::I64(vec![100, 200, 300]), None)],
        None,
        None,
    )
    .unwrap();
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let port = listener.local_addr().unwrap().port();

    let handle = thread::spawn(move || {
        for i in 0..2 {
            let (mut sock, _) = listener.accept().unwrap();
            let _ = read_full_http_request(&mut sock);
            if i == 0 {
                let hdr = format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: application/vnd.actobase.wire+binary\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                    frame.len()
                );
                sock.write_all(hdr.as_bytes()).unwrap();
                sock.write_all(&frame).unwrap();
            } else {
                let body = b"{\"status\":\"ok\",\"rows\":2}";
                let hdr = format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                    body.len()
                );
                sock.write_all(hdr.as_bytes()).unwrap();
                sock.write_all(body).unwrap();
            }
        }
    });

    let client = ActobaseClient::new(ClientConfig::new(
        format!("http://127.0.0.1:{port}"),
        "ak_test",
        "proj_alpha",
    ))
    .unwrap();
    assert_eq!(
        client.console_url().unwrap(),
        format!("http://127.0.0.1:{port}/console/proj_alpha")
    );

    let batch = client.query_wire("SELECT k FROM t").unwrap();
    let view = batch.view().unwrap();
    assert_eq!(view.n_rows, 3);
    assert_eq!(view.column("k").unwrap().get_i64(2).unwrap(), 300);

    let imp = client
        .auto_import("events", ImportFormat::Csv, ImportMode::Merge, "a,b\n1,2\n3,4\n")
        .unwrap();
    assert_eq!(imp.status, 200);
    handle.join().unwrap();
}
