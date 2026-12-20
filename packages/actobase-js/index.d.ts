export type DType =
  | "i32"
  | "i64"
  | "u32"
  | "u64"
  | "f64"
  | "bool"
  | "date32"
  | "dict_str"
  | "rel"
  | "bitmap64";

export interface QueryMeta {
  totalGroups: bigint | number;
  resultNRows: bigint | number;
  checksumF64: number;
  checksumI64: bigint | number;
  execMs: number;
  wallMs: number;
  compileMs: number;
  cacheHit: boolean;
  status: number;
}

export interface ColumnInput {
  name: string;
  dtype: DType;
  values: ArrayLike<number | bigint | boolean>;
  dict?: string[];
  validity?: ArrayLike<number | boolean>;
}

export interface WireBatch {
  schemaHash: bigint;
  nRows: number;
  nCols: number;
  flags: number;
  colNames: string[];
  colDtypes: DType[];
  columns: Record<string, Int32Array | Uint32Array | BigInt64Array | BigUint64Array | Float64Array | Uint8Array>;
  dicts: Record<string, string[]>;
  validMasks: Record<string, Uint8Array>;
  queryMeta: QueryMeta | null;
}

export interface ClientOptions {
  apiUrl: string;
  apiKey?: string;
  projectId?: string;
  fetch?: typeof fetch;
  edgeClient?: {
    loadAcw1(tableName: string, bytes: Uint8Array, schemaOpt?: unknown): unknown;
    from(tableName: string): unknown;
  } | null;
}

export function blake2b64(bytes: Uint8Array): bigint;
export function schemaHash(specs: Array<[string, DType]>): bigint;
export function encodeColumnar(
  columns: ColumnInput[],
  opts?: { queryMeta?: QueryMeta; schemaHash?: bigint | number },
): Uint8Array;
export function decodeColumnar(input: Uint8Array | ArrayBuffer): WireBatch;
export function isRowValid(batch: WireBatch, colName: string, row: number): boolean;

export class ActobaseClient {
  readonly apiUrl: string;
  readonly projectId: string;
  readonly edge: ClientOptions["edgeClient"];
  constructor(opts: ClientOptions);
  consoleUrl(): string;
  queryWire(sql: string): Promise<WireBatch>;
  autoImport(
    table: string,
    format: "csv" | "ndjson" | "json",
    mode: "merge" | "replace",
    data: string,
  ): Promise<Record<string, unknown>>;
  loadLocalAcw1(tableName: string, frameOrColumns: Uint8Array | ColumnInput[], schemaOpt?: unknown): unknown;
}
