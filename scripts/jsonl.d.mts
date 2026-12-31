export declare function jsonlRecords(
  body: AsyncIterable<Uint8Array>,
  name: string,
  warn?: (message: string) => void,
): AsyncGenerator<unknown, void, undefined>;
export declare function eachRecord(
  body: AsyncIterable<Uint8Array>,
  name: string,
  onRecord: (record: unknown) => void,
  warn?: (message: string) => void,
): Promise<void>;
