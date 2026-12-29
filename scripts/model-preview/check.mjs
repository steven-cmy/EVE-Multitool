/**
 * 逐个检查有预览的物品能不能凑出配方、解码模型，列出失败的和客户端里缺的文件。
 *
 *   node scripts/model-preview/check.mjs <缓存目录> [--skins] [--parts]
 *
 * 会下载配方和模型（只下载一次，存在缓存目录），贴图只查清单里有没有，不下载。
 * `--skins` 再查每款涂装，连特效一起算；`--parts` 再查三级战略巡洋舰的每种子系统组合，不解码模型。
 */
import { createAssembler } from './assemble.mjs';
import { createModels } from './plugin.mjs';

/** 同时查几件，不给资源服务器添负担 */
const AT_ONCE = 2;

const [cacheDir, ...flags] = process.argv.slice(2);
if (!cacheDir) throw new Error('usage: node check.mjs <cache dir> [--skins] [--parts]');

const { resources, getModels, getSkins, optionsOf } = await createModels(cacheDir);
const missing = new Set();
const assembler = createAssembler({ ...resources, onMissing: (file) => missing.add(file) });
const models = await getModels();

async function run(title, jobs) {
  const failed = [];
  const queue = [...jobs];
  let done = 0;
  const work = async () => {
    for (let job = queue.shift(); job; job = queue.shift()) {
      try {
        await job.run();
      } catch (error) {
        failed.push(`${job.name}: ${error instanceof Error ? error.message : error}`);
      }
      if (++done % 500 === 0) console.log(`${title} ${done}/${jobs.length}`);
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, work));
  console.log(`${title}: ${jobs.length - failed.length} ok, ${failed.length} failed`);
  for (const line of failed) console.log(`  ${line}`);
}

/** 模型和贴图都要在清单里 */
const listed = async (model, options) => {
  for (const file of await assembler.files(model, options)) {
    if (!(await resources.has(file))) throw new Error(`not in the client resource list: ${file}`);
  }
};

const byHull = [...models].sort(([, a], [, b]) => a.hull.localeCompare(b.hull));
// 几千个 NPC 共用一千来种外观，除了名称都一样的只查一件
const looks = new Map();
for (const [typeID, model] of byHull) {
  const look = JSON.stringify({ ...model, name: undefined });
  if (!looks.has(look)) looks.set(look, [typeID, model]);
}
console.log(`${models.size} types, ${looks.size} looks`);
await run(
  'models',
  [...looks.values()].map(([typeID, model]) => ({
    name: `${typeID} ${model.name.en}`,
    run: async () => {
      const options = await optionsOf(model, {});
      await assembler.build(model, options);
      await listed(model, options);
    },
  })),
);

if (flags.includes('--skins')) {
  const skins = [...(await getSkins()).skins.values()];
  await run(
    'skins',
    byHull.flatMap(([typeID, model]) =>
      skins
        .filter((skin) => skin.ships.includes(typeID))
        .map((skin) => ({
          name: `${skin.id} ${skin.name.en} / ${model.name.en}`,
          run: async () => {
            const options = await optionsOf(model, { skin: skin.id });
            await assembler.effects(model, options);
            await listed(model, options);
          },
        })),
    ),
  );
}

if (flags.includes('--parts')) {
  const numbers = [1, 2, 3];
  const all = numbers.flatMap((a) =>
    numbers.flatMap((b) => numbers.flatMap((c) => numbers.map((d) => [a, b, c, d]))),
  );
  await run(
    'subsystems',
    byHull
      .filter(([, model]) => model.slots)
      .flatMap(([, model]) =>
        all.map((parts) => ({
          name: `${model.name.en} ${parts.join('')}`,
          run: async () => listed(model, await optionsOf(model, { parts })),
        })),
      ),
  );
}

console.log(`missing files: ${missing.size}`);
for (const file of [...missing].sort()) console.log(`  ${file}`);
