/**
 * 逐个检查有预览的物品能不能凑出配方、解码模型，列出失败的和客户端里缺的文件。
 *
 *   node scripts/model-preview/check.mjs <缓存目录> [--skins] [--parts] [--threads=N] [--report=文件]
 *
 * 会下载配方和模型（只下载一次，存在缓存目录），贴图只查清单里有没有，不下载。
 * `--skins` 再查每款涂装，连特效一起算；`--parts` 再查三级战略巡洋舰的每种子系统组合，不解码模型。
 * `--report` 把每一件的结果摘要写进文件，改了计算以后用来逐件对比。
 * 有一件失败、没查到，或者线程出错，退出码就是 1。
 */
import { createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { availableParallelism, totalmem } from 'node:os';
import { parseArgs } from 'node:util';
import { Worker } from 'node:worker_threads';
import { batchesOf, listJobs, summaryOf } from './checkJobs.mjs';
import { createModels } from './plugin.mjs';

/** 同时下载几个，不给资源服务器添负担 */
const DOWNLOADS = 2;

const { values: flags, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    skins: { type: 'boolean' },
    parts: { type: 'boolean' },
    threads: { type: 'string' },
    report: { type: 'string' },
  },
});
const [cacheDir] = positionals;
/** 一个线程最多用多少内存（MB）；解码最大的建筑要 2 GB 多 */
const MEMORY = 3072;
// 留两个核给系统和主线程，内存也要够分
const enough = Math.floor(totalmem() / 1024 / 1024 / 5120);
const most = Math.min(availableParallelism() - 2, enough);
const threads = Number(flags.threads ?? Math.max(1, most));
if (!cacheDir || !Number.isInteger(threads) || threads < 1) {
  throw new Error(
    'usage: node check.mjs <cache dir> [--skins] [--parts] [--threads=N] [--report=file]',
  );
}

const { resources, getModels, getSkins, optionsOf } = await createModels(cacheDir);
const models = await getModels();
const jobs = await listJobs({
  models,
  skins: flags.skins ? [...(await getSkins()).skins.values()] : [],
  parts: flags.parts,
  optionsOf,
});
// 清单先存到本机，各线程直接读
await resources.list();
const build = await resources.build();

const batches = batchesOf(jobs);
const results = Array(jobs.length);
const missing = new Set();
let done = 0;
console.log(`${models.size} types, ${jobs.length} checks, ${threads} threads`);

let downloading = 0;
const queue = [];
/** 排队下载；同一个文件同时只下载一次，下载过的直接返回（见 resources.mjs） */
async function fetchTo(name) {
  if (downloading >= DOWNLOADS) await new Promise((resolve) => queue.push(resolve));
  else downloading++;
  try {
    await resources.raw(name);
  } finally {
    const next = queue.shift();
    if (next) next();
    else downloading--;
  }
}

const finished = (n, result) => {
  results[n] = result;
  if (++done % 500 === 0) console.log(`${done}/${jobs.length}`);
};

/** 一个线程，直到没有下一批；中途出错的，那一件算失败，剩下的放回去 */
const runThread = () =>
  new Promise((resolve) => {
    const worker = new Worker(new URL('./checkWorker.mjs', import.meta.url), {
      workerData: { cacheDir, build, digest: Boolean(flags.report) },
      // 新生代大一些，少停下来回收
      resourceLimits: { maxOldGenerationSizeMb: MEMORY, maxYoungGenerationSizeMb: 192 },
    });
    let left = [];
    let current;
    let problem;
    let over = false;
    worker.on('message', async (message) => {
      if (message.type === 'next') {
        left = batches.shift() ?? [];
        if (left.length === 0) {
          over = true;
          return void worker.terminate();
        }
        const batch = left.map((n) => ({
          n,
          job: { title: jobs[n].title, model: jobs[n].model, options: jobs[n].options },
        }));
        worker.postMessage({ type: 'batch', batch });
      } else if (message.type === 'start') current = message.n;
      else if (message.type === 'done') {
        for (const file of message.missing) missing.add(file);
        left = left.filter((n) => n !== message.n);
        current = undefined;
        finished(message.n, message.result);
      } else {
        const error = await fetchTo(message.name).then(
          () => undefined,
          (reason) => (reason instanceof Error ? reason.message : String(reason)),
        );
        worker.postMessage({ type: 'fetched', id: message.id, error });
      }
    });
    worker.on('error', (error) => (problem = error));
    worker.on('exit', () => {
      if (over) return resolve();
      const why = problem instanceof Error ? problem.message : 'stopped';
      console.log(`thread failed: ${why}`);
      process.exitCode = 1;
      if (current !== undefined) finished(current, { error: `thread failed: ${why}` });
      const rest = left.filter((n) => n !== current);
      if (rest.length > 0) batches.unshift(rest);
      resolve();
    });
  });
async function keepRunning() {
  while (batches.length > 0) {
    const before = done;
    await runThread();
    // 一件都没查成就停了，再开一个也一样；没查到的最后算失败
    if (done === before) return;
  }
}
await Promise.all(Array.from({ length: threads }, keepRunning));

for (const { title, total, failed } of summaryOf(jobs, results)) {
  console.log(`${title}: ${total - failed.length} ok, ${failed.length} failed`);
  for (const line of failed) console.log(`  ${line}`);
  if (failed.length > 0) process.exitCode = 1;
}
console.log(`missing files: ${missing.size}`);
for (const file of [...missing].sort()) console.log(`  ${file}`);

if (flags.report) {
  const lines = jobs
    .map(({ title, name }, n) => {
      const { digest, error } = results[n] ?? { error: 'not checked' };
      return JSON.stringify({ title, name, ...digest, error });
    })
    .sort();
  await writeFile(flags.report, `${lines.join('\n')}\n`);
  const sum = createHash('sha1').update(lines.join('\n')).digest('hex');
  console.log(`report: ${lines.length} lines, ${sum}`);
}
