/** 检查用的一个线程：向主线程要一批，逐件查，每查完一件报一次。 */
import { createHash } from 'node:crypto';
import { parentPort, workerData } from 'node:worker_threads';
import { createAssembler } from './assemble.mjs';
import { createResources } from './resources.mjs';

const { cacheDir, build, digest } = workerData;

const waiting = new Map();
let asked = 0;
/** 缺的文件都由主线程下载：同时下载几个由它管，也不会有两个线程写同一个文件 */
const fetchTo = (name) =>
  new Promise((resolve, reject) => {
    const id = ++asked;
    waiting.set(id, { resolve, reject });
    parentPort.postMessage({ type: 'fetch', id, name });
  });

const resources = createResources(cacheDir, { build, fetchTo });
const missing = new Set();
const assembler = createAssembler({
  ...resources,
  onMissing: (file) => missing.add(file),
  // 同一种船体排在一起，留一个就够；最大的建筑一个就要一两 GB
  shapesKept: 1,
});

const sha1 = (value) => createHash('sha1').update(JSON.stringify(value)).digest('hex');

async function check({ title, model, options }) {
  const { files, effects, built } =
    title === 'subsystems'
      ? { files: await assembler.files(model, options) }
      : await assembler.inspect(model, options, title === 'models');
  // 模型和贴图都要在清单里
  for (const file of files) {
    if (!(await resources.has(file))) throw new Error(`not in the client resource list: ${file}`);
  }
  if (!digest) return undefined;
  return {
    files: sha1([...files].sort()),
    ...(effects && { effects: sha1(effects) }),
    ...(built && {
      // 特效树会互相指着，不能转成文字；它的结果已经在 `effects` 里
      json: sha1({ ...built.json, effects: undefined }),
      data: createHash('sha1').update(built.data).digest('hex'),
    }),
  };
}

async function work(batch) {
  for (const { n, job } of batch) {
    parentPort.postMessage({ type: 'start', n });
    missing.clear();
    const result = {};
    try {
      result.digest = await check(job);
    } catch (error) {
      result.error = error instanceof Error ? error.message : String(error);
    }
    parentPort.postMessage({ type: 'done', n, result, missing: [...missing] });
  }
  parentPort.postMessage({ type: 'next' });
}

parentPort.on('message', (message) => {
  if (message.type === 'batch') return void work(message.batch);
  const { resolve, reject } = waiting.get(message.id);
  waiting.delete(message.id);
  if (message.error === undefined) resolve();
  else reject(new Error(message.error));
});
parentPort.postMessage({ type: 'next' });
