/**
 * 涂装（SKIN）：哪些涂装给哪艘船用、由哪个许可证物品给出、换成什么势力配方、材质和图案。
 * 数据来自 SDE 的 skins、skinLicenses、skinMaterials、graphicMaterialSets，存在本机，一周更新一次。
 */
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { download, store } from './resources.mjs';

const SDE = 'https://sde.evetech.net/tranquility/latest';
const TABLES = ['skins', 'skinLicenses', 'skinMaterials', 'graphicMaterialSets'];
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

const rows = (text) =>
  text
    .split('\n')
    .filter((line) => line.trim())
    .map((line) => JSON.parse(line));

/**
 * @param tables 四张表的内容
 * @param ships 有模型的舰船 typeID
 */
export function buildSkins(tables, ships) {
  const materials = new Map(tables.skinMaterials.map((row) => [row.skinMaterialID, row]));
  const sets = new Map(tables.graphicMaterialSets.map((row) => [row.materialSetID, row]));
  const skins = new Map();
  for (const row of tables.skins) {
    const fits = (row.types ?? []).filter((typeID) => ships.includes(typeID));
    const material = materials.get(row.skinMaterialID);
    const set = sets.get(material?.materialSetID);
    // 只收宁静服务器上看得到的
    if (fits.length === 0 || !row.visibleTranquility || !set) continue;
    skins.set(row.skinID, {
      id: row.skinID,
      ships: fits,
      name: material.displayName ?? { en: row.internalName },
      look: {
        faction: set.sofFactionName,
        materials: [set.material1, set.material2, set.material3, set.material4],
        pattern: set.sofPatternName,
        patternMaterials: [set.custommaterial1, set.custommaterial2],
        folder: set.resPathInsert,
      },
    });
  }
  const licenses = {};
  for (const { licenseTypeID, skinID } of tables.skinLicenses) {
    const skin = skins.get(skinID);
    if (skin) licenses[licenseTypeID] = { ship: skin.ships[0], skin: skinID };
  }
  return { skins, licenses };
}

async function table(cacheDir, name) {
  const file = path.join(cacheDir, 'sde', `${name}.jsonl`);
  const age = await stat(file).then(
    (info) => Date.now() - info.mtimeMs,
    () => Infinity,
  );
  if (age > MAX_AGE_MS) {
    try {
      const body = await download(`${SDE}/${name}.jsonl`);
      const text = body[0] === 0x1f && body[1] === 0x8b ? gunzipSync(body) : body;
      // 读得懂才换掉旧的
      rows(text.toString());
      await store(file, text);
    } catch (error) {
      if (age === Infinity) throw error;
    }
  }
  return rows((await readFile(file)).toString());
}

/** 读几张 SDE 表，存在本机，一周更新一次 */
export const loadTables = async (cacheDir, names) =>
  Object.fromEntries(
    await Promise.all(names.map(async (name) => [name, await table(cacheDir, name)])),
  );

export const loadSkins = async (cacheDir, ships) =>
  buildSkins(await loadTables(cacheDir, TABLES), ships);
