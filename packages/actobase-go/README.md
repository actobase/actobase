# actobase-go

Zero-dependency Go client and `ACTOWIRE v1` 64-byte-aligned binary columnar codec for [Actobase](https://actobase.com).

## Features

- Standard library only (`go 1.24`, zero external module dependencies).
- Columnar `ACTOWIRE v1` encode/decode and schema hashing (`wire.go`).
- `Client` with strict HTTPS/loopback checks and structured errors (`client.go`).

## Use Locally

Use this directory directly while the standalone `github.com/actobase/actobase-go` mirror repo is staged (or reference it via a `replace` directive in `go.mod`):

```sh
git clone https://github.com/actobase/actobase.git
cd actobase/packages/actobase-go
```

## Verify Locally

```sh
go vet ./...
go test ./...
```

## Links

- Documentation: [https://actobase.com/docs/sdks](https://actobase.com/docs/sdks)
- Wire protocol spec: [../../spec/ACTOWIRE_V1.md](../../spec/ACTOWIRE_V1.md)
- License: MIT
