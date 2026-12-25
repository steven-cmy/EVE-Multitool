/**
 * 生成 public/sde/system-planets.json：星系 → 各类型行星数量（行星开发工具用）。
 *
 * mapPlanets 整表有 46MB，前端不能下载，所以在构建时流式读一遍，只留 solarSystemID 和行星 typeID。
 * 输出：systems 是一维行 [solarSystemID, 行星typeID, 数量, 行星typeID, 数量, ...]，约 300 KB。
 * 可单独运行：node scripts/systemPlanets.mjs（从 SDE 取最新版本）。
 */
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { Readable } from 'node:stream';

const SDE_BASE = (process.env.SDE_BASE || 'https://sde.evetech.net').replace(/\/+$/, '');
const TENANT = 'tranquility';
const MIN_PLANET_COUNT = 50000;

/** `onRecord`：顺便把每条行星记录交给调用方，整表只下载一次 */
export async function buildSystemPlanets(release, outFile, onRecord) {
  const url = `${SDE_BASE}/${TENANT}/${release}/mapPlanets.jsonl`;
  console.log(`[sde:index] downloading ${url}`);
  const response = await fetch(url);
  if (!response.ok) {
    console.error(`[sde:index] HTTP ${response.status} for ${url}`);
    process.exit(1);
  }
  /** @type {Map<number, Map<number, number>>} */
  const systems = new Map();
  let planetCount = 0;
  for await (const line of readline.createInterface({
    input: Readable.fromWeb(response.body),
    crlfDelay: Infinity,
  })) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const record = JSON.parse(trimmed);
      onRecord?.(record);
      if (!Number.isInteger(record.solarSystemID) || !Number.isInteger(record.typeID)) continue;
      const counts = systems.get(record.solarSystemID) ?? new Map();
      counts.set(record.typeID, (counts.get(record.typeID) ?? 0) + 1);
      systems.set(record.solarSystemID, counts);
      planetCount++;
    } catch {
      // 单个坏行不影响整体
    }
  }
  if (planetCount < MIN_PLANET_COUNT) {
    console.error(`[sde:index] planet count ${planetCount} < ${MIN_PLANET_COUNT}, looks like a broken download`);
    process.exit(1);
  }
  const rows = [...systems]
    .sort((a, b) => a[0] - b[0])
    .map(([id, counts]) => [id, ...[...counts].sort((a, b) => a[0] - b[0]).flat()]);
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(
    outFile,
    JSON.stringify({ release, generatedAt: new Date().toISOString(), systems: rows }),
  );
  console.log(
    `[sde:index] wrote ${outFile} (${(fs.statSync(outFile).size / 1024).toFixed(1)} KB, ${rows.length} systems, ${planetCount} planets)`,
  );
}

// 单独运行时
if (process.argv[1]?.endsWith('systemPlanets.mjs')) {
  const info = await (await fetch(`${SDE_BASE}/${TENANT}/latest/`)).json();
  await buildSystemPlanets(info.release, path.join(
      process.env.SDE_OUT_DIR ? path.resolve(process.env.SDE_OUT_DIR) : path.join(process.cwd(), 'public', 'sde'),
      'system-planets.json',
    ));
}
