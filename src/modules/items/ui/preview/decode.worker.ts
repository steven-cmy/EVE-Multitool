/** 在 Worker 里解码客户端的配方和模型，凑成预览要用的一份；解码库只在这里加载 */
import { createAssembler } from '../../../../../scripts/model-preview/assemble.mjs';
import { createCelestials } from '../../../../../scripts/model-preview/celestials.mjs';
import { decodeEffectMesh, decodeSpots } from '../../../../../scripts/model-preview/decode.mjs';
import type { DecodeCalls, DecodeReply, DecodeRequest } from './decoder';
import { createSource } from './source';

let base = '';
const source = createSource(
  () => base,
  undefined,
  // 主线程那边把它当下载进度
  (file) => self.postMessage(file),
);
const assembler = createAssembler(source);
const celestials = createCelestials(source);

/** 解码的结果会留着再用，交出去的是一份拷贝 */
const copy = (data: Uint8Array): ArrayBuffer => new Uint8Array(data).buffer;

const need = async (path: string): Promise<Uint8Array> => {
  const body = await source.read(path);
  if (!body) throw new Error(`not in the client resource list: ${path}`);
  return body;
};

/** 没写的字段去掉，数组里空着的变成 null */
const plain = <T extends object>({ json, data }: { json: T; data: Uint8Array }) => ({
  recipe: JSON.parse(JSON.stringify(json)),
  geometry: copy(data),
});

const calls: DecodeCalls = {
  size: async (model, chosen) => source.size(await assembler.files(model, chosen)),
  parts: (model) => assembler.defaultParts(model),
  model: async (model, chosen) => plain(await assembler.build(model, chosen)),
  turret: async (model, ship, chosen) => plain(await assembler.turret(model, ship, chosen)),
  mesh: async (path, index) => copy(decodeEffectMesh(await need(path), index)),
  spots: async (path, index) => copy(decodeSpots(await need(path), index)),
  body: celestials.body,
  flare: celestials.flare,
  ball: celestials.ball,
  simple: async (graphic) => plain(await celestials.simple(graphic)),
};

const buffersIn = (result: unknown): Transferable[] =>
  [result, (result as { geometry?: unknown } | undefined)?.geometry].filter(
    (item) => item instanceof ArrayBuffer,
  );

self.onmessage = async ({ data: { id, base: from, name, args } }: MessageEvent<DecodeRequest>) => {
  base = from;
  const reply = (message: DecodeReply, buffers: Transferable[] = []) =>
    self.postMessage(message, { transfer: buffers });
  try {
    const call = calls[name] as (...values: unknown[]) => Promise<unknown>;
    const result = await call(...args);
    reply({ id, result }, buffersIn(result));
  } catch (error) {
    reply({ id, error: error instanceof Error ? error.message : String(error) });
  }
};
