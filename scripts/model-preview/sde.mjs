/** 官方静态数据（SDE）的几张表，存在本机，一周更新一次。 */
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { download, store } from './resources.mjs';

const BASE = (process.env.SDE_BASE || 'https://sde.evetech.net').replace(/\/+$/, '');
const SDE = `${BASE}/tranquility/latest`;
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

/** 物品表连说明一共 150 MB，只留用得到的字段 */
const KEEP = {
  types: ['typeID', 'groupID', 'graphicID', 'factionID', 'raceID', 'published', 'name'],
  groups: ['groupID', 'categoryID', 'name'],
  // 行星和卫星的整表有 250 MB，地图打包只要它们用哪份配方
  mapPlanets: ['attributes'],
  mapMoons: ['attributes'],
  mapStars: ['typeID'],
};

const lines = (text) => text.split('\n').filter((line) => line.trim());

/** 只留要用的字段；没列出的表原样留着 */
export function slim(name, text) {
  const keep = KEEP[name];
  if (!keep) return text;
  return lines(text)
    .map((line) => {
      const row = JSON.parse(line);
      return JSON.stringify(Object.fromEntries(keep.map((field) => [field, row[field]])));
    })
    .join('\n');
}

async function table(cacheDir, name, agent) {
  const file = path.join(cacheDir, 'sde', `${name}${KEEP[name] ? '.slim' : ''}.jsonl`);
  const age = await stat(file).then(
    (info) => Date.now() - info.mtimeMs,
    () => Infinity,
  );
  if (age > MAX_AGE_MS) {
    try {
      const body = await download(`${SDE}/${name}.jsonl`, agent);
      const text = (body[0] === 0x1f && body[1] === 0x8b ? gunzipSync(body) : body).toString();
      // 读得懂才换掉旧的
      const kept = slim(name, text);
      lines(kept).forEach((line) => JSON.parse(line));
      await store(file, kept);
    } catch (error) {
      if (age === Infinity) throw error;
    }
  }
  return lines((await readFile(file)).toString()).map((line) => JSON.parse(line));
}

/** 读几张表 */
export const loadTables = async (cacheDir, names, agent) =>
  Object.fromEntries(
    await Promise.all(names.map(async (name) => [name, await table(cacheDir, name, agent)])),
  );
