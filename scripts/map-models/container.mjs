/**
 * 地图用的一个文件：4 字节小端的头长度，JSON 头，然后几段二进制依次接着。存的时候再整个 gzip。
 * 各段的长度写在头的 `parts` 里。打包脚本和浏览器共用。
 */
export function joinFile(head, parts = []) {
  const text = new TextEncoder().encode(
    JSON.stringify({ ...head, parts: parts.map((part) => part.byteLength) }),
  );
  const all = new Uint8Array(parts.reduce((sum, part) => sum + part.byteLength, 4 + text.length));
  new DataView(all.buffer).setUint32(0, text.length, true);
  all.set(text, 4);
  let offset = 4 + text.length;
  for (const part of parts) {
    all.set(new Uint8Array(part.buffer, part.byteOffset, part.byteLength), offset);
    offset += part.byteLength;
  }
  return all;
}

/** 每段都是自己的一份拷贝，可以直接当 float32 读 */
export function splitFile(bytes) {
  const size = new DataView(bytes.buffer, bytes.byteOffset, 4).getUint32(0, true);
  const { parts, ...head } = JSON.parse(new TextDecoder().decode(bytes.subarray(4, 4 + size)));
  let offset = 4 + size;
  return { head, parts: parts.map((length) => bytes.slice(offset, (offset += length))) };
}
