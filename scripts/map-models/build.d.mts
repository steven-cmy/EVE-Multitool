interface Entry {
  file: string;
  size: number;
  packed: number;
}

export const PACK_TABLES: string[];
export const ROCKS: number[];
/** 见 build.mjs；资源、表格和解码由调用的一方给 */
export function buildPack(tools: {
  resources: {
    build(): Promise<string>;
    entry(name: string): Promise<Entry | undefined>;
    read(name: string): Promise<Uint8Array | undefined>;
  };
  tables(): Promise<Record<string, unknown[]>>;
  out: string;
  generator: string;
  log(message: string): void;
  /** 测试用的假解码器 */
  decoders?: object;
}): Promise<'unchanged' | 'packed'>;
