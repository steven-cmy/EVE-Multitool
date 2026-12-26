/**
 * 低精度模型：星系内地图拉近后用。只有船体和贴图，没有涂装、灯光、尾焰。
 * 客户端给每个模型都备了一份低精度的（文件名带 _lowdetail），贴图只有几 KB。
 */
import {
  AREA_TYPES,
  areaMaterials,
  COLOR_TYPES,
  colorOf,
  materialNames,
  materialValues,
  texturesOf,
  variantPath,
} from './recipe.mjs';

const FACTORY = 'res:/dx9/model/spaceobjectfactory';

export const lowPath = (file) => file.replace(/(\.\w+)$/, '_lowdetail$1');

/** 船体、势力、材质 → 各分区的材质和贴图 */
export const simpleAreas = (hull, faction, materials) =>
  (hull.opaqueAreas ?? []).map((area) => ({
    index: area.index ?? 0,
    count: area.count ?? 1,
    type: AREA_TYPES[area.areaType ?? 0] ?? 'Primary',
    heat: /heat/i.test(area.shader ?? ''),
    patterned: false,
    materials: areaMaterials(faction, area).map((name) => materialValues(materials[name])),
    glow: colorOf(
      faction,
      faction.areaTypes?.[AREA_TYPES[area.areaType ?? 0]]?.colorType ??
        (area.areaType ? 0 : COLOR_TYPES.indexOf('Hull')),
    ),
    textures: texturesOf(area.textures),
  }));

/**
 * @param graphic SDE graphics 里的一行
 * @param read 按路径读一个资源，没有时返回 undefined
 * @param has 有没有这个资源
 */
export async function buildSimple(graphic, { read, has, decodeBlack, decodeGeometry }) {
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
      materialNames(hull, faction).map(async (name) => [name, await factory('materials', name)]),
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
  const geometry = await low(hull.geometryResFilePath);
  const { data, info } = decodeGeometry(await need(geometry ?? hull.geometryResFilePath));
  return { json: { areas, geometry: info }, data };
}
