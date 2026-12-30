/**
 * 低精度模型：星系内地图拉近后用。只有形状和基础颜色，没有反光、灯光和特效。
 * 客户端给每个模型都备了一份低精度的（文件名带 _lowdetail），贴图只有几 KB。
 */
import {
  areaMaterials,
  materialNames,
  materialValues,
  texturesOf,
  variantPath,
} from './recipe.mjs';

/**
 * 低精度的还超过这么多字节就不用了，由页面显示图标。跨学科研究协会的两种空间站是 36 和 30 MB，
 * 解码要 2 GB 内存，只在 `roomy` 的电脑上用
 */
const TOO_BIG = 20_000_000;
const ROOMY_TOO_BIG = 40_000_000;

const FACTORY = 'res:/dx9/model/spaceobjectfactory';

export const lowPath = (file) => file.replace(/(\.\w+)$/, '_lowdetail$1');

/** 只要两张：基础颜色，和每处用哪种材质 */
const baseTextures = (list) => {
  const { albedo, material } = texturesOf(list);
  return { ...(albedo && { albedo }), ...(material && { material }) };
};

/** 船体、势力、材质 → 各分区的材质和贴图 */
export const simpleAreas = (hull, faction, materials) =>
  (hull.opaqueAreas ?? []).map((area) => ({
    index: area.index ?? 0,
    count: area.count ?? 1,
    materials: areaMaterials(faction, area, undefined, materials).map((name) => {
      const { diffuse, fresnel } = materialValues(materials[name]);
      return { diffuse, fresnel };
    }),
    textures: baseTextures(area.textures),
  }));

/**
 * @param graphic SDE graphics 里的一行
 * @param roomy 内存够不够解码最大的那几个
 * @param read 按路径读一个资源，没有时返回 undefined
 * @param has 有没有这个资源
 * @param bytes 资源多大
 * @returns 太大的是 undefined
 */
export async function buildSimple(
  graphic,
  { read, has, bytes, decodeBlack, decodeGeometry },
  roomy = false,
) {
  const need = async (name) => {
    const body = await read(name);
    if (!body) throw new Error(`not in the client resource list: ${name}`);
    return body;
  };
  const factory = async (folder, name) =>
    decodeBlack(await need(`${FACTORY}/${folder}/${name}.black`));
  const [hull, faction] = await Promise.all([
    factory('hulls', graphic.sofHullName),
    factory('factions', graphic.sofFactionName),
  ]);
  const materials = Object.fromEntries(
    await Promise.all(
      materialNames(hull, faction).map(async (name) => {
        // 只是候选，客户端里没有的用下一个
        const known = await has(`${FACTORY}/materials/${name}.black`);
        return [name, known ? await factory('materials', name) : undefined];
      }),
    ),
  );
  /** 有低精度的就用低精度的；配方写了、客户端里却没有的贴图是 undefined */
  const low = async (file) => {
    for (const name of [lowPath(file), file]) if (await has(name)) return name;
    return undefined;
  };
  const areas = simpleAreas(hull, faction, materials);
  for (const area of areas) {
    const found = await Promise.all(
      Object.entries(area.textures).map(async ([name, file]) => {
        const variant = variantPath(file, faction.resPathInsert);
        return [name, await low((await has(variant)) ? variant : file)];
      }),
    );
    area.textures = Object.fromEntries(found.filter(([, file]) => file));
  }
  const geometry = (await low(hull.geometryResFilePath)) ?? hull.geometryResFilePath;
  if ((await bytes(geometry)) > (roomy ? ROOMY_TOO_BIG : TOO_BIG)) return undefined;
  const { data, info } = decodeGeometry(await need(geometry));
  return { json: { areas, geometry: info }, data };
}
