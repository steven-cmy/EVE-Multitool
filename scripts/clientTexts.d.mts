/** `wanted` 里没有的编号不读 */
export function readTexts(data: Buffer, wanted: ReadonlySet<number>): Map<number, string>;
export function readLocalized(
  client: { read(path: string): Promise<Buffer> },
  wanted: ReadonlySet<number>,
): Promise<Map<number, Partial<Record<string, string>>>>;
