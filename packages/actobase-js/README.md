# @actobase/sdk

Zero-dependency JavaScript and TypeScript SDK for [Actobase](https://actobase.com) with the 64-byte-aligned `ACTOWIRE v1` binary columnar codec and optional local-first WebAssembly support.

## Features

- Zero runtime dependencies (`dependencies: {}`), ESM-native (`Node >= 20`, `Bun >= 1.2`, modern edge runtimes).
- Full TypeScript declarations (`index.d.ts`).
- `ACTOWIRE v1` columnar encode/decode (`encodeColumnar`, `decodeColumnar`, `schemaHash`, `blake2b64`).
- `ActobaseClient` with TLS validation and strict header/credential checks.

## Install

Install from this repository directory while npm publishing is staged:

```sh
git clone https://github.com/actobase/actobase.git
cd actobase/packages/actobase-js
node --input-type=module -e "import { ActobaseClient } from './index.mjs'; console.log(typeof ActobaseClient)"
```

## Quick Example

```js
import { ActobaseClient, encodeColumnar, decodeColumnar } from "./index.mjs";

const client = new ActobaseClient({
  apiUrl: "https://api.actobase.com",
  apiKey: process.env.ACTOBASE_API_KEY,
  projectId: "default",
});

console.log(client.consoleUrl());
```

## Links

- Documentation: [https://actobase.com/docs/sdks](https://actobase.com/docs/sdks)
- Wire protocol spec: [../../spec/ACTOWIRE_V1.md](../../spec/ACTOWIRE_V1.md)
- License: MIT
