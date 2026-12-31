/**
 * 把船体、势力、材质三类配方合成预览要用的一份数据。纯函数，不读文件也不联网。
 *
 * 配方文件里等于默认值的字段会省略，所以取值时都要补默认值（默认值见 CarbonEngineJS 的 SOF 数据类）。
 */
import { ownBone, skinnedBone } from './bones.mjs';
import { compose, point } from './math.mjs';

/** 配方里的贴花用途。柱面的贴花还没做，先不取 */
const DECAL_KIND = { 0: 'marking', 1: 'killmark', 2: 'hole', 5: 'glow', 6: 'logo' };

/** 一条灯带最多画多少盏 */
const MAX_LINE = 500;

/** 船体的几种分区。`clip` 是贴图上有镂空的，`glass` 是半透明的 */
const SURFACES = { opaqueAreas: undefined, decalAreas: 'clip', transparentAreas: 'glass' };
/** 分区的编号按这几种一起数 */
const AREA_SETS = [...Object.keys(SURFACES), 'additiveAreas', 'distortionAreas'];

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

/** 标志贴花的 `logoType` → 势力配方里的哪一种标志 */
const LOGO_TYPES = ['Primary', 'Secondary', 'Tertiary', 'Marking_01', 'Marking_02'];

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

/** 部位没写颜色编号时用船体色 */
export const HULL_COLOR = COLOR_TYPES.indexOf('Hull');

const add = (a, b) => [0, 1, 2].map((i) => (a?.[i] ?? 0) + b[i]);

/** 配方里一组组的东西，和每组的清单叫什么 */
const PLACED_SETS = {
  decalSets: 'items',
  spriteSets: 'items',
  spriteLineSets: 'items',
  planeSets: 'items',
  hazeSets: 'items',
  lightSets: 'items',
  spotlightSets: 'items',
  bannerSets: 'banners',
  locatorSets: 'locators',
};

/** 移动一件东西：有的写位置，有的写整个变换 */
const move = (item, by) =>
  item.transform
    ? {
        ...item,
        transform: item.transform.map((v, i) => v + (i >= 12 && i < 15 ? by[i - 12] : 0)),
      }
    : { ...item, position: add(item.position, by) };

/**
 * 三级战略巡洋舰：四个子系统的配方接成一份。下一个子系统接在上一个的 next_subsystem 处，
 * 分区编号接着往下数；附带的特效只用第一个子系统的。规则对照 carbonengine/trinity 的 EveSOF（MIT）。
 * 贴花记下是第几个子系统的（`part`），它贴的面要换成拼好的模型里的编号；`offsets` 是各子系统的位置。
 */
export function mergeHulls(hulls) {
  const merged = { ...hulls[0], booster: { items: [] } };
  for (const name of [...AREA_SETS, ...Object.keys(PLACED_SETS)]) merged[name] = [];
  const offsets = [];
  let offset = [0, 0, 0];
  let areas = 0;
  hulls.forEach((hull, part) => {
    offsets.push(offset);
    for (const name of AREA_SETS) {
      const list = hull[name] ?? [];
      merged[name].push(...list.map((area) => ({ ...area, index: (area.index ?? 0) + areas })));
    }
    for (const [name, list] of Object.entries(PLACED_SETS)) {
      merged[name].push(
        ...(hull[name] ?? []).map((set) => ({
          ...set,
          [list]: (set[list] ?? []).map((item) => ({
            ...move(item, offset),
            part,
            // 贴花在哪个分区上
            ...(name === 'decalSets' && { meshIndex: (item.meshIndex ?? 0) + areas }),
          })),
        })),
      );
    }
    merged.booster.items.push(...(hull.booster?.items ?? []).map((item) => move(item, offset)));
    areas += AREA_SETS.reduce((sum, name) => sum + (hull[name]?.length ?? 0), 0);
    const next = (hull.locatorSets ?? []).find((set) => set.name === 'next_subsystem');
    if (next?.locators?.[0]) offset = add(next.locators[0].position, offset);
  });
  merged.locatorTurrets = hulls.flatMap((hull, part) =>
    (hull.locatorTurrets ?? []).map((mount) => ({
      ...mount,
      ...(mount.transform && move(mount, offsets[part])),
    })),
  );
  // 几个子系统有同名的位置组时合成一组
  const byName = new Map();
  for (const set of merged.locatorSets) {
    const same = byName.get(set.name);
    if (same) same.locators.push(...set.locators);
    else byName.set(set.name, set);
  }
  merged.locatorSets = [...byName.values()];
  // .../asc1/asc1_t3_s1v3/asc1_t3_s1v3.gr2 → .../asc1/asc1_t3_all/asc1_t3_3122.gr2
  const variants = hulls.map((hull) => hull.name.slice(-1)).join('');
  merged.geometryResFilePath = hulls[0].geometryResFilePath.replace(
    /_s\dv\d\/([^/]*)_s\dv\d\.gr2$/i,
    `_all/$1_${variants}.gr2`,
  );
  return { hull: merged, offsets };
}

/** 三级战略巡洋舰的默认模型用的是哪四种子系统，看它的贴图 */
export const defaultParts = (hull) =>
  [1, 2, 3, 4].map((slot) => {
    const paths = (hull.opaqueAreas ?? []).flatMap((area) => area.textures ?? []);
    const found = paths
      .map(({ resFilePath }) => new RegExp(`_s${slot}v(\\d)_`, 'i').exec(resFilePath)?.[1])
      .find(Boolean);
    return Number(found ?? 1);
  });

export const rgb = (value) => [value?.[0] ?? 0, value?.[1] ?? 0, value?.[2] ?? 0];

export const colorNamed = (faction, name) => rgb(faction.colorSet?.[name]);

export const colorOf = (faction, type) => colorNamed(faction, COLOR_TYPES[type ?? 0]);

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

/** 引擎喷口和尾焰。喷口的位置、大小在船体配方里，颜色在种族配方里 */
function enginesOf(hull, race) {
  const booster = race?.booster;
  const nozzles = hull.booster?.items ?? [];
  if (!booster || nozzles.length === 0) return undefined;
  return {
    nozzles: nozzles.map((item) => ({
      transform: Array.from(item.transform),
      shapes: [item.atlasIndex0 ?? 0, item.atlasIndex1 ?? 0],
      trail: hull.booster.hasTrails !== false && (item.hasTrail ?? true),
      lamp: item.lightScale ?? 1,
    })),
    alwaysOn: hull.booster.alwaysOn ?? false,
    // 引擎只把第一层的噪声频率交给着色器，两层共用
    plume: [plumeOf(booster.shape0, booster.shape0), plumeOf(booster.shape1, booster.shape0)],
    glow: { color: rgb(booster.glowColor), size: booster.glowScale ?? 1 },
    halo: {
      color: rgb(booster.haloColor),
      round: booster.symHaloScale ?? 1,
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
    lamp: booster.lightColor && {
      radius: [booster.lightRadius ?? 0, booster.lightWarpRadius ?? 0],
      color: [rgb(booster.lightColor), rgb(booster.lightWarpColor ?? booster.lightColor)],
      offset: booster.lightOffset ?? 0,
      noise: [booster.lightFlickerAmplitude ?? 0, booster.lightFlickerFrequency ?? 0],
    },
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

/** 写了名称的；空字符串和 None 都算没写 */
const written = (names) => names.filter((name) => name && !/^none$/i.test(name));

/** 残骸的断面不管哪个势力都用通用配方里的一套，优先于别的。依据是引擎的 EveSOFDNA.cpp */
const wreckMaterial = (area, generic) =>
  AREA_TYPES[area.areaType ?? 0] === 'Wreck' ? generic?.genericWreckMaterial : undefined;

/**
 * 某个分区四种材质各自的候选，前面的优先：残骸断面通用的，涂装指定的（分区可以按位屏蔽，例如玻璃全部屏蔽），
 * 势力配方里分区自己的，主分区的。
 */
export function materialChoices(faction, area, look, generic) {
  const wreck = wreckMaterial(area, generic);
  const own = faction.areaTypes?.[AREA_TYPES[area.areaType ?? 0]] ?? {};
  const base = faction.areaTypes?.Primary ?? {};
  return [0, 1, 2, 3].map((n) => {
    const blocked = ((area.blockedMaterials ?? 0) >> n) & 1;
    const name = `material${n + 1}`;
    return written([
      wreck?.[name],
      blocked ? undefined : look?.materials[n],
      own[name],
      base[name],
    ]);
  });
}

/** 图案两层的材质：涂装的，然后是势力配方里的 */
const patternChoices = (faction, look) =>
  [0, 1].map((n) =>
    written([look?.patternMaterials[n], faction[`defaultPatternLayer${n + 1}MaterialName`]]),
  );

/** 每种材质用第一个客户端里有配方的 */
const firstFound = (choices, materials) =>
  choices.map((names) => names.find((name) => materials[name]));

/** 某个分区四种材质的名称。`materials` 是加载好的，客户端里没有的那几个是 undefined */
export const areaMaterials = (faction, area, look, materials, generic) =>
  firstFound(materialChoices(faction, area, look, generic), materials);

const WRAP = ['repeat', 'clamp', 'border'];

/** 图案：每层一张黑白图，按船体各自的位置投上去，白的地方换成另一种材质。最多两层 */
function patternOf(hull, faction, materials, look, pattern) {
  // 同一种船体可以写两遍，客户端按名字存，后面的盖掉前面的
  const at = pattern?.projections?.findLast((entry) => entry.name === hull.name);
  if (!at) return [];
  const names = firstFound(patternChoices(faction, look), materials);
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

/** 这艘船可能用到的全部材质名称，挑哪个要等加载以后 */
export function materialNames(hull, faction, look, generic) {
  const areas = Object.keys(SURFACES).flatMap((set) => hull[set] ?? []);
  const names = areas.flatMap((area) => materialChoices(faction, area, look, generic));
  return [...new Set([...names, ...patternChoices(faction, look)].flat())];
}

/** 配方里写在一件东西上的参数 */
const parameterOf = (item, name) =>
  (item.parameters ?? []).find((entry) => entry.name === name)?.value;

const logoTextures = (decal) => Object.keys(decal.textures).length > 0;

/** 护盾、电弧这类只发光的分区：两层移动的贴图 */
const energyOf = (area) => {
  const [low, power] = parameterOf(area, 'FresnelFactors') ?? [0, 1];
  return {
    index: area.index ?? 0,
    count: area.count ?? 1,
    textures: texturesOf(area.textures),
    color: rgb(parameterOf(area, 'BaseColor') ?? [1, 1, 1]),
    fresnel: [low, power],
    layers: [1, 2].map((n) => ({
      scale: (parameterOf(area, `Layer${n}Transform`) ?? [1, 1]).slice(0, 2),
      scroll: (parameterOf(area, `Layer${n}Scroll`) ?? [0, 0]).slice(0, 2),
    })),
  };
};

/** 贴花所贴的面：每级精细度一份，取和船体模型同一级（最高一级）的 */
const decalIndices = (decal) => {
  const first = decal.indexBuffers?.[0];
  return Array.from(first?.indexBuffer ?? first?.indices ?? []);
};

/**
 * @param hull 船体配方
 * @param faction 势力配方
 * @param materials 材质名称 → 材质配方
 * @param scene 种族配方、星云贴图、通用配方；换了涂装时还有涂装和它的图案配方
 */
/**
 * 旗舰和大型建筑表面重复铺开的细节：最多三层，每层是 [重复几次, 强度, 转多少弧度]。
 * 着色器没有公开，各个数的用途是按数值和贴图推的。
 */
function detailsOf(area) {
  if (!/detail|rock/i.test(area.shader ?? '')) return undefined;
  const layers = [1, 2, 3].map((n) => {
    const [scale = 0, amount = 0, turn = 0] = parameterOf(area, `Detail${n}Data`) ?? [];
    return [scale, amount, turn];
  });
  const selector = parameterOf(area, 'DetailSelector');
  if (!selector || layers.every(([scale, amount]) => !scale || !amount)) return undefined;
  return {
    details: {
      layers,
      selector,
      albedo: rgb(parameterOf(area, 'DetailAlbedoColor')),
      fresnel: rgb(parameterOf(area, 'DetailFresnelColor')),
    },
  };
}

/** 有的残骸断面第三个数是负的，最多只烧到这么黑 */
const HALF_BURNT = 0.6;

/** 残骸和受损星门的断面：烟灰贴图重复几次，烧得多重，最多盖掉多少，烟灰的颜色 */
function burnOf(area, type) {
  if (!/quadwreck/i.test(area.shader ?? '')) return undefined;
  const [repeat = 1, strength = 1, limit = 0] = parameterOf(area, 'WreckFactors') ?? [];
  return {
    burn: {
      repeat,
      strength,
      most: type === 'Wreck' && limit < 0 ? HALF_BURNT : 1,
      color: rgb(parameterOf(area, 'WreckColor')),
    },
  };
}

/** 一组灯里的每一盏，记下它跟着哪根骨骼 */
const itemsOf = (set) =>
  (set.items ?? []).map((item) => ({ ...item, bone: skinnedBone(set, item, 0) }));

/** 灯带：沿一条线或一圈等距排开的航行灯，后一盏比前一盏晚一点闪 */
function alongLine(item) {
  const { spacing = 1, isCircle, scaling = [1, 1, 1] } = item;
  const at = compose(item.position, item.rotation);
  // 线：横向缩放是盏数，间隔是距离；圈：间隔是盏数，缩放是半径
  const count = Math.min(MAX_LINE, Math.floor(isCircle ? spacing : scaling[0]));
  return Array.from({ length: Math.max(0, count) }, (_, i) => {
    const angle = (i / spacing) * Math.PI * 2;
    return {
      ...item,
      position: point(
        at,
        isCircle
          ? [scaling[0] * Math.sin(angle), 0, scaling[1] * Math.cos(angle)]
          : [i * spacing, 0, 0],
      ),
      blinkPhase: (item.blinkPhase ?? 0) + (item.blinkPhaseShift ?? 0) * i,
    };
  });
}

export function buildRecipe(hull, faction, materials, { race, sky, generic, look, pattern }) {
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
    // 涂装自己带的破洞：洞里的灯用涂装的颜色。残骸的破洞在 primary 组里，没有
    .flatMap(({ items, visibilityGroup = 'primary' }) =>
      (items ?? []).map((item) => ({ ...item, painted: visibilityGroup !== 'primary' })),
    )
    .filter((decal) => DECAL_KIND[decal.usage ?? 0])
    .map((decal) => {
      const kind = DECAL_KIND[decal.usage ?? 0];
      // 势力标志的贴图在势力配方里；没有这一种的不画
      const logo = faction.logoSet?.[LOGO_TYPES[decal.logoType ?? 0]];
      return {
        name: decal.name ?? '',
        area: decal.meshIndex ?? 0,
        bone: ownBone(decal.boneIndex),
        kind,
        position: decal.position ?? [0, 0, 0],
        rotation: decal.rotation ?? [0, 0, 0, 1],
        scaling: decal.scaling ?? [1, 1, 1],
        textures: texturesOf(kind === 'logo' ? logo?.textures : decal.textures),
        indices: decalIndices(decal),
        ...(decal.part !== undefined && { part: decal.part }),
        ...(kind === 'killmark' && { glow: colorOf(faction, decal.glowColorType) }),
        ...(kind === 'hole' && {
          glow: rgb(parameterOf(decal, 'DecalGlowColor')),
          ...(decal.painted && { lamp: colorOf(faction, decal.glowColorType) }),
        }),
        ...(kind === 'glow' && {
          glow: rgb(
            parameterOf(decal, 'DecalGlowColor') ?? colorOf(faction, decal.glowColorType),
          ).map((v) => v * (parameterOf(decal, 'DecalIntensityData')?.[0] ?? 1)),
        }),
      };
    })
    .filter((decal) => decal.indices.length > 0 && (decal.kind !== 'logo' || logoTextures(decal)));

  return {
    // 有的配方写的是反斜杠
    geometry: hull.geometryResFilePath.replaceAll('\\', '/'),
    areas: Object.entries(SURFACES).flatMap(([set, surface]) =>
      (hull[set] ?? []).map((area) => ({
        ...(surface && { surface }),
        index: area.index ?? 0,
        count: area.count ?? 1,
        type: AREA_TYPES[area.areaType ?? 0] ?? 'Primary',
        heat: /heat/i.test(area.shader ?? ''),
        patterned: patterned.has(area.shader),
        materials: areaMaterials(faction, area, look, materials, generic).map((name) =>
          materialValues(materials[name]),
        ),
        glow: colorOf(
          faction,
          wreckMaterial(area, generic)?.colorType ??
            (faction.areaTypes?.[AREA_TYPES[area.areaType ?? 0]] ?? faction.areaTypes?.Primary)
              ?.colorType ??
            HULL_COLOR,
        ),
        ...(parameterOf(area, 'SailsDetailData') && {
          sails: parameterOf(area, 'SailsDetailData'),
        }),
        ...detailsOf(area),
        ...burnOf(area, AREA_TYPES[area.areaType ?? 0]),
        textures: texturesOf(area.textures),
      })),
    ),
    energy: (hull.additiveAreas ?? []).map(energyOf),
    pattern: layers,
    decals,
    lights: [
      ...shown(hull.spriteSets).flatMap(itemsOf),
      ...shown(hull.spriteLineSets).flatMap((set) => itemsOf(set).flatMap(alongLine)),
    ].map((item) => ({
      bone: item.bone,
      position: item.position ?? [0, 0, 0],
      color: colorOf(faction, item.colorType).map((v) => v * (item.intensity ?? 1)),
      blinkRate: item.blinkRate ?? 0.1,
      blinkPhase: item.blinkPhase ?? 0,
      minScale: item.minScale ?? 1,
      maxScale: item.maxScale ?? 10,
    })),
    engines: enginesOf(hull, race),
    // 完整的一张 25 MB，用 1.5 MB 的低清版
    sky,
    logos: { corporation: generic.resPathDefaultCorp, alliance: generic.resPathDefaultAlliance },
    hologram: hologramOf(generic.bannerShader),
    // 早期的船体不分组，直接列出来
    banners: (hull.sof6
      ? shown(hull.bannerSets).flatMap((set) => set.banners ?? [])
      : shown(hull.banners)
    )
      .filter((banner) => BANNER_KIND[banner.usage ?? 3])
      .map((banner) => ({
        kind: BANNER_KIND[banner.usage],
        name: banner.name ?? '',
        bone: ownBone(banner.boneIndex),
        position: banner.position ?? [0, 0, 0],
        rotation: banner.rotation ?? [0, 0, 0, 1],
        scaling: banner.scaling ?? [1, 1, 1],
      })),
  };
}
