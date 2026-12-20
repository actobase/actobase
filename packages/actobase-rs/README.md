# actobase (Rust SDK)

Zero-dependency Rust client and `ACTOWIRE v1` 64-byte-aligned binary columnar codec for [Actobase](https://actobase.com).

## Features

- Zero external crate dependencies (`[dependencies]` is empty).
- Typed columnar encoding and zero-copy viewing (`encode_columnar`, `decode_columnar`, `WireBatchView`, `ColumnData`, `ColumnView`).
- BLAKE2b-64 schema hashing (`schema_hash`, `schema_hash_table`, `blake2b_64`).
- `ActobaseClient` with TLS checks, import helpers, and structured `ActobaseError`.

## Use from Git

Reference this crate path from `Cargo.toml` while crates.io publishing is staged:

```toml
[dependencies]
actobase = { git = "https://github.com/actobase/actobase.git", package = "actobase" }
```

## Verify Locally

```sh
cargo test --offline
```

## Links

- Documentation: [https://actobase.com/docs/sdks](https://actobase.com/docs/sdks)
- Wire protocol spec: [../../spec/ACTOWIRE_V1.md](../../spec/ACTOWIRE_V1.md)
- License: MIT
