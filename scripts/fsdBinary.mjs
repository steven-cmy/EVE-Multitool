/**
 * 客户端 .fsdbinary 的读法。没有列名，记录定长；前 16 字节是结构指纹，变了就抛错，不猜。
 * 指针 8 字节，从 0x18 算起，0 是没有。
 */
const BASE = 0x18;
/** 最外层的字典从这里开始 */
export const TOP = 0x20;

const count = (data, at) => Number(data.readBigUInt64LE(at));
const target = (data, at) => {
  const to = count(data, at);
  return to ? to + BASE : 0;
};

export function checkLayout(data, { path, layout }) {
  const found = data.subarray(0, 16).toString('hex');
  if (found !== layout) throw new Error(`${path} has a new layout (${found})`);
}

/** 字典里每条记录从哪里开始 */
export function* dictRows(data, at, size) {
  const table = target(data, at);
  if (!table) return;
  for (let k = 0; k < count(data, table); k++) {
    const bucket = target(data, table + 8 + 8 * k);
    if (bucket) for (let j = 0; j < count(data, bucket); j++) yield bucket + 8 + j * size;
  }
}

/** 列表里每条记录从哪里开始 */
export function* listRows(data, at, size) {
  const list = target(data, at);
  if (list) for (let j = 0; j < count(data, list); j++) yield list + 8 + j * size;
}

export function textAt(data, at) {
  const text = target(data, at);
  return text ? data.toString('utf8', text + 8, text + 8 + count(data, text)) : '';
}
