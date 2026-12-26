/**
 * 把船体、势力、材质三类配方合成预览要用的一份数据。纯函数，不读文件也不联网。
 *
 * 配方文件里等于默认值的字段会省略，所以取值时都要补默认值（默认值见 CarbonEngineJS 的 SOF 数据类）。
 */

/** 配方里的贴花用途。破洞、柱面和自发光的贴花还没做，先不取 */
const DECAL_KIND = { 0: 'marking', 1: 'killmark', 6: 'logo' };

/** 徽标位的用途：0 联盟徽标，1 军团徽标，其余是空间站广告牌之类 */
const BANNER_KIND = { 0: 'alliance', 1: 'corporation' };

/** 船体分区类型 → 势力配方里的分区名 */
const AREA_TYPES = [
  'Primary',
  'Glass',
  'Sails',
  'Reactor',
  'Darkhull',
  'Wreck',
  'Rock',
  'Monument',
  'Ornament',
  'SimplePrimary',
  'Turret',
];

/** 颜色编号 → 势力配方里的颜色名 */
const COLOR_TYPES = [
  'Primary',
  'Secondary',
  'Tertiary',
  'Black',
  'White',
  'Yellow',
  'Orange',
  'Red',
  'Blue',
  'Green',
  'Cyan',
  'Fire',
  'Hull',
  'Glass',
  'Reactor',
  'Darkhull',
  'Booster',
  'Killmark',
  'PrimaryLight',
  'SecondaryLight',
  'TertiaryLight',
  'WhiteLight',
];

const rgb = (value) => [value?.[0] ?? 0, value?.[1] ?? 0, value?.[2] ?? 0];

const colorOf = (faction, type) => rgb(faction.colorSet?.[COLOR_TYPES[type ?? 0]]);

/** 引擎喷口和尾焰。喷口的位置、大小在船体配方里，颜色在种族配方里 */
function enginesOf(hull, race) {
  const booster = race?.booster;
  const nozzles = hull.booster?.items ?? [];
  if (!booster || nozzles.length === 0) return undefined;
  return {
    nozzles: nozzles.map((item) => ({
      transform: Array.from(item.transform),
      shape: item.atlasIndex0 ?? 0,
      trail: item.hasTrail ?? true,
    })),
    plume: [rgb(booster.shape0?.color), rgb(booster.shape1?.color)],
    glow: { color: rgb(booster.glowColor), size: booster.glowScale ?? 1 },
    halo: {
      color: rgb(booster.haloColor),
      width: booster.haloScaleX ?? 1,
      height: booster.haloScaleY ?? 1,
    },
    trail: rgb(booster.trailColor),
    shapes: booster.shapeAtlasResPath,
    shapeCount: booster.shapeAtlasCount ?? 1,
  };
}

/** 贴图列表 → { 名称: 路径 }；名称去掉 Map 后缀和贴花的 Decal 前缀 */
const texturesOf = (list) =>
  Object.fromEntries(
    (list ?? []).map((entry) => [
      entry.name
        .replace(/^Decal/, '')
        .replace(/Map$/, '')
        .replace(/^./, (c) => c.toLowerCase()),
      entry.resFilePath,
    ]),
  );

/**
 * 默认看得见的部件：没写分组的、primary，加上势力开放的分组。
 * 警用涂装、活动装饰等分组不在其中。
 */
export function visibleGroups(faction) {
  const groups = (faction.visibilityGroupSet?.visibilityGroups ?? []).map((entry) => entry.str);
  return new Set(['', 'primary', ...groups]);
}

/** 某个分区四种材质的名称：分区自己的优先，没写的用主分区的 */
export function areaMaterials(faction, areaType) {
  const own = faction.areaTypes?.[AREA_TYPES[areaType ?? 0]] ?? {};
  const base = faction.areaTypes?.Primary ?? {};
  return [1, 2, 3, 4].map((n) => own[`material${n}`] ?? base[`material${n}`]);
}

/** 材质配方 → 着色要用的四个量 */
export function materialValues(material) {
  const values = Object.fromEntries((material?.parameters ?? []).map((p) => [p.name, p.value]));
  return {
    diffuse: rgb(values.DiffuseColor),
    fresnel: rgb(values.FresnelColor),
    dust: rgb(values.DustDiffuseColor),
    gloss: values.Gloss?.[0] ?? 0.5,
  };
}

/** 这艘船用到的全部材质名称 */
export function materialNames(hull, faction) {
  const names = (hull.opaqueAreas ?? []).flatMap((area) => areaMaterials(faction, area.areaType));
  return [...new Set(names.filter(Boolean))];
}

/** 贴花所贴的面：每级精细度一份，取和船体模型同一级（最高一级）的 */
const decalIndices = (decal) => {
  const first = decal.indexBuffers?.[0];
  return Array.from(first?.indexBuffer ?? first?.indices ?? []);
};

/**
 * @param hull 船体配方
 * @param faction 势力配方
 * @param materials 材质名称 → 材质配方
 * @param scene 种族配方、星云名称和默认徽标
 */
export function buildRecipe(hull, faction, materials, { race, nebula, logos }) {
  const groups = visibleGroups(faction);
  const shown = (sets) => (sets ?? []).filter((set) => groups.has(set.visibilityGroup ?? ''));
  const decals = shown(hull.decalSets)
    .flatMap((set) => set.items ?? [])
    .filter((decal) => DECAL_KIND[decal.usage ?? 0])
    .map((decal) => {
      const kind = DECAL_KIND[decal.usage ?? 0];
      // 势力徽标的贴图在势力配方里
      const logo = faction.logoSet?.[decal.logoType === 1 ? 'Secondary' : 'Primary'];
      return {
        name: decal.name ?? '',
        kind,
        position: decal.position ?? [0, 0, 0],
        rotation: decal.rotation ?? [0, 0, 0, 1],
        scaling: decal.scaling ?? [1, 1, 1],
        textures: texturesOf(kind === 'logo' ? logo?.textures : decal.textures),
        indices: decalIndices(decal),
        ...(kind === 'killmark' && { glow: colorOf(faction, decal.glowColorType) }),
      };
    })
    .filter((decal) => decal.indices.length > 0);

  return {
    geometry: hull.geometryResFilePath,
    areas: (hull.opaqueAreas ?? []).map((area) => ({
      index: area.index ?? 0,
      count: area.count ?? 1,
      type: AREA_TYPES[area.areaType ?? 0] ?? 'Primary',
      heat: /heat/i.test(area.shader ?? ''),
      materials: areaMaterials(faction, area.areaType).map((name) =>
        materialValues(materials[name]),
      ),
      glow: colorOf(
        faction,
        faction.areaTypes?.[AREA_TYPES[area.areaType ?? 0]]?.colorType ??
          // 主分区没写颜色编号时用船体色
          (area.areaType ? 0 : COLOR_TYPES.indexOf('Hull')),
      ),
      textures: texturesOf(area.textures),
    })),
    decals,
    lights: shown(hull.spriteSets)
      .flatMap((set) => set.items ?? [])
      .map((item) => ({
        position: item.position ?? [0, 0, 0],
        color: colorOf(faction, item.colorType).map((v) => v * (item.intensity ?? 1)),
        blinkRate: item.blinkRate ?? 0.1,
        blinkPhase: item.blinkPhase ?? 0,
        minScale: item.minScale ?? 1,
        maxScale: item.maxScale ?? 10,
      })),
    engines: enginesOf(hull, race),
    // 完整的一张 25 MB，用 1.5 MB 的低清版
    sky: `res:/dx9/scene/universe/${nebula}_cube_lowdetail.dds`,
    logos,
    banners: shown(hull.bannerSets)
      .flatMap((set) => set.banners ?? [])
      .filter((banner) => BANNER_KIND[banner.usage ?? 3])
      .map((banner) => ({
        kind: BANNER_KIND[banner.usage],
        name: banner.name ?? '',
        position: banner.position ?? [0, 0, 0],
        rotation: banner.rotation ?? [0, 0, 0, 1],
        scaling: banner.scaling ?? [1, 1, 1],
      })),
  };
}
