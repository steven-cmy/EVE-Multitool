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
export const AREA_TYPES = [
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
export const COLOR_TYPES = [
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
  'PrimaryHologram',
  'SecondaryHologram',
  'TertiaryHologram',
  'State0',
  'State1',
  'State2',
  'State3',
  'StateVulnerable',
  'StateInvulnerable',
  'PrimaryForcefield',
  'SecondaryForcefield',
  'PrimaryBanner',
  'PrimaryFx',
  'SecondaryFx',
  'PrimarySpotlight',
  'SecondarySpotlight',
  'TertiarySpotlight',
];

export const rgb = (value) => [value?.[0] ?? 0, value?.[1] ?? 0, value?.[2] ?? 0];

export const colorNamed = (faction, name) => rgb(faction.colorSet?.[name]);

export const colorOf = (faction, type) => colorNamed(faction, COLOR_TYPES[type ?? 0]);

/** 引擎喷口和尾焰。喷口的位置、大小在船体配方里，颜色在种族配方里 */
/** 一层火焰：颜色，和噪声的速度、频率、喷口处与末端的幅度 */
const plumeOf = (shape, first) => {
  const four = (value) => Array.from(value ?? [0, 0, 0, 0]);
  return {
    color: rgb(shape?.color),
    speed: shape?.noiseSpeed ?? 0,
    frequency: four(first?.noiseFrequency),
    // 字段名在客户端里就拼成 Ampliture
    start: four(shape?.noiseAmplitureStart),
    end: four(shape?.noiseAmplitureEnd),
  };
};

function enginesOf(hull, race) {
  const booster = race?.booster;
  const nozzles = hull.booster?.items ?? [];
  if (!booster || nozzles.length === 0) return undefined;
  return {
    nozzles: nozzles.map((item) => ({
      transform: Array.from(item.transform),
      shapes: [item.atlasIndex0 ?? 0, item.atlasIndex1 ?? 0],
      trail: item.hasTrail ?? true,
    })),
    // 引擎只把第一层的噪声频率交给着色器，两层共用
    plume: [plumeOf(booster.shape0, booster.shape0), plumeOf(booster.shape1, booster.shape0)],
    glow: { color: rgb(booster.glowColor), size: booster.glowScale ?? 1 },
    halo: {
      color: rgb(booster.haloColor),
      width: booster.haloScaleX ?? 1,
      height: booster.haloScaleY ?? 1,
    },
    // 跃迁时换成的颜色；haloColor 的这个字段在客户端里就拼成 Halp
    warp: {
      plume: [
        plumeOf(booster.warpShape0, booster.warpShape0),
        plumeOf(booster.warpShape1, booster.warpShape0),
      ],
      glow: rgb(booster.warpGlowColor),
      halo: rgb(booster.warpHalpColor),
    },
    trail: rgb(booster.trailColor),
    shapes: booster.shapeAtlasResPath,
    gradients: [booster.gradient0ResPath, booster.gradient1ResPath],
    // 引擎里写死的路径
    noise: 'res:/texture/global/noise32cube_volume.dds',
    shapeCount: booster.shapeAtlasCount ?? 1,
  };
}

/**
 * 徽标的全息投影：干扰纹、从上往下的亮带、横向扫描线三张贴图，和颜色、缩放、移动速度。
 * 都取自通用配方的徽标着色器设置。
 */
function hologramOf(shader) {
  const values = Object.fromEntries(
    (shader?.defaultParameters ?? []).map((p) => [p.name, p.value]),
  );
  const { layer1, layer2, mask } = texturesOf(shader?.defaultTextures);
  if (!layer1 || !layer2 || !mask) return undefined;
  const four = (value, fallback) => Array.from(value ?? fallback).slice(0, 4);
  return {
    noise: layer1,
    pulse: layer2,
    lines: mask,
    noiseScale: four(values.Layer1Transform, [1, 1, 0, 0]),
    pulseScale: four(values.Layer2Transform, [1, 1, 0, 0]),
    // 前两个数是干扰纹、后两个数是亮带每秒移动多少
    scroll: four(values.LayerScroll, [0, 0, 0, 0]),
    color: rgb(values.Color ?? [1, 1, 1]),
  };
}

/** 贴图列表 → { 名称: 路径 }；名称去掉 Map 后缀和贴花的 Decal 前缀 */
export const texturesOf = (list) =>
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
 * 看得见的部件：势力开放的分组。没写分组的部件属于 primary，
 * 有的势力（例如警用涂装）不开放 primary，换成自己的一套。
 */
export function visibleGroups(faction) {
  const groups = (faction.visibilityGroupSet?.visibilityGroups ?? []).map((entry) => entry.str);
  return new Set(groups.length > 0 ? groups : ['primary']);
}

/**
 * 某个分区四种材质的名称：涂装指定的优先（分区可以按位屏蔽，例如玻璃全部屏蔽），
 * 然后是势力配方里分区自己的，没写的用主分区的。
 */
export function areaMaterials(faction, area, look) {
  const own = faction.areaTypes?.[AREA_TYPES[area.areaType ?? 0]] ?? {};
  const base = faction.areaTypes?.Primary ?? {};
  return [0, 1, 2, 3].map((n) => {
    const blocked = ((area.blockedMaterials ?? 0) >> n) & 1;
    const name = `material${n + 1}`;
    return (blocked ? undefined : look?.materials[n]) ?? own[name] ?? base[name];
  });
}

/** 图案两层的材质名称：涂装没写时用势力配方里的 */
const patternMaterials = (faction, look) => [
  look?.patternMaterials[0] ?? faction.defaultPatternLayer1MaterialName,
  look?.patternMaterials[1] ?? faction.defaultPatternLayer2MaterialName,
];

const WRAP = ['repeat', 'clamp', 'border'];

/** 图案：每层一张黑白图，按船体各自的位置投上去，白的地方换成另一种材质。最多两层 */
function patternOf(hull, faction, materials, look, pattern) {
  const at = pattern?.projections?.find((entry) => entry.name === hull.name);
  if (!at) return [];
  const names = patternMaterials(faction, look);
  return [
    [pattern.layer1, at.transformLayer1],
    [pattern.layer2, at.transformLayer2],
  ].flatMap(([layer, transform]) => {
    if (!layer?.textureResFilePath || !transform) return [];
    const source = layer.materialSource ?? 0;
    const material = materials[names[source - 4]];
    if (source >= 4 && !material) return [];
    return {
      texture: layer.textureResFilePath,
      position: transform.position ?? [0, 0, 0],
      rotation: transform.rotation ?? [0, 0, 0, 1],
      scaling: transform.scaling ?? [1, 1, 1],
      mirrored: transform.isMirrored ?? false,
      wrap: [WRAP[layer.projectionTypeU ?? 0], WRAP[layer.projectionTypeV ?? 0]],
      // 0 到 3 是船体自己的四种材质
      material: source >= 4 ? materialValues(material) : source,
      targets: [1, 2, 3, 4].map((n) => ((layer[`isTargetMtl${n}`] ?? true) ? 1 : 0)),
    };
  });
}

/** 有的涂装换用子目录里的贴图：`mf4/mf4_t1_m.dds` → `mf4/navy/mf4_t1_navy_m.dds` */
export function variantPath(file, folder) {
  if (!folder || folder.toLowerCase() === 'none') return file;
  return file.replace(/([^/]*)(_[^_/]*)$/, `${folder}/$1_${folder}$2`);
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
export function materialNames(hull, faction, look) {
  const names = (hull.opaqueAreas ?? []).flatMap((area) => areaMaterials(faction, area, look));
  return [...new Set([...names, ...patternMaterials(faction, look)].filter(Boolean))];
}

const logoTextures = (decal) => Object.keys(decal.textures).length > 0;

/** 贴花所贴的面：每级精细度一份，取和船体模型同一级（最高一级）的 */
const decalIndices = (decal) => {
  const first = decal.indexBuffers?.[0];
  return Array.from(first?.indexBuffer ?? first?.indices ?? []);
};

/**
 * @param hull 船体配方
 * @param faction 势力配方
 * @param materials 材质名称 → 材质配方
 * @param scene 种族配方、星云名称、通用配方；换了涂装时还有涂装和它的图案配方
 */
export function buildRecipe(hull, faction, materials, { race, nebula, generic, look, pattern }) {
  const groups = visibleGroups(faction);
  const layers = patternOf(hull, faction, materials, look, pattern);
  // 玻璃、帆板的着色器不接图案
  const patterned = new Set(
    (generic.areaShaders ?? [])
      .filter((entry) => entry.defaultTextures?.some(({ name }) => name.startsWith('PatternMask')))
      .map((entry) => entry.shader),
  );
  const shown = (sets) =>
    (sets ?? []).filter((set) => groups.has(set.visibilityGroup ?? 'primary'));
  const decals = shown(hull.decalSets)
    .flatMap((set) => set.items ?? [])
    .filter((decal) => DECAL_KIND[decal.usage ?? 0])
    .map((decal) => {
      const kind = DECAL_KIND[decal.usage ?? 0];
      // 势力徽标的贴图在势力配方里
      const logo = faction.logoSet?.[decal.logoType === 1 ? 'Secondary' : 'Primary'];
      return {
        name: decal.name ?? '',
        bone: decal.boneIndex ?? 0,
        kind,
        position: decal.position ?? [0, 0, 0],
        rotation: decal.rotation ?? [0, 0, 0, 1],
        scaling: decal.scaling ?? [1, 1, 1],
        textures: texturesOf(kind === 'logo' ? logo?.textures : decal.textures),
        indices: decalIndices(decal),
        ...(kind === 'killmark' && { glow: colorOf(faction, decal.glowColorType) }),
      };
    })
    // 有的涂装没有势力徽标
    .filter((decal) => decal.indices.length > 0 && (decal.kind !== 'logo' || logoTextures(decal)));

  return {
    geometry: hull.geometryResFilePath,
    areas: (hull.opaqueAreas ?? []).map((area) => ({
      index: area.index ?? 0,
      count: area.count ?? 1,
      type: AREA_TYPES[area.areaType ?? 0] ?? 'Primary',
      heat: /heat/i.test(area.shader ?? ''),
      patterned: patterned.has(area.shader),
      materials: areaMaterials(faction, area, look).map((name) => materialValues(materials[name])),
      glow: colorOf(
        faction,
        faction.areaTypes?.[AREA_TYPES[area.areaType ?? 0]]?.colorType ??
          // 主分区没写颜色编号时用船体色
          (area.areaType ? 0 : COLOR_TYPES.indexOf('Hull')),
      ),
      textures: texturesOf(area.textures),
    })),
    pattern: layers,
    decals,
    lights: shown(hull.spriteSets)
      .flatMap((set) => set.items ?? [])
      .map((item) => ({
        bone: item.boneIndex ?? 0,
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
    logos: { corporation: generic.resPathDefaultCorp, alliance: generic.resPathDefaultAlliance },
    hologram: hologramOf(generic.bannerShader),
    banners: shown(hull.bannerSets)
      .flatMap((set) => set.banners ?? [])
      .filter((banner) => BANNER_KIND[banner.usage ?? 3])
      .map((banner) => ({
        kind: BANNER_KIND[banner.usage],
        name: banner.name ?? '',
        bone: banner.boneIndex ?? 0,
        position: banner.position ?? [0, 0, 0],
        rotation: banner.rotation ?? [0, 0, 0, 1],
        scaling: banner.scaling ?? [1, 1, 1],
      })),
  };
}
