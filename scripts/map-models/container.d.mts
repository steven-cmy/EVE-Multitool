export function joinFile(head: object, parts?: readonly ArrayBufferView[]): Uint8Array<ArrayBuffer>;
export function splitFile<T>(bytes: Uint8Array): { head: T; parts: Uint8Array<ArrayBuffer>[] };
