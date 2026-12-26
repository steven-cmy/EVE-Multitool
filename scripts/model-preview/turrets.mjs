/**
 * 炮台、发射器这类装备的模型：配色、展示用的场景，和船上的安装位置。纯函数，输入是解码后的配方。
 * 规则对照 carbonengine/trinity 的 EveSOF、EveTurretSet、EveMobile（MIT）。
 */
import { areaMaterials, colorNamed, colorOf, materialValues, rgb, texturesOf } from './recipe.mjs';

/** 展示装备的场景：背景，和一块带网格的地面 */
export const STAGE_FILES = {
  scene: 'res:/dx9/scene/fitting/previewturrets',
  ship: 'res:/dx9/model/ship/iconpreview/previewturretship',
};

/** 展示弹药的场景 */
export const AMMO_STAGE_FILES = {
  scene: 'res:/dx9/scene/fitting/previewammo',
  ship: 'res:/dx9/model/ship/iconpreview/previewammoship',
};

/** SDE 里写的是 .red，客户端里是编译好的 .black。命中效果（弹药写的是这个）不算 */
export const turretFile = (file) =>
  /^res:\/dx9\/model\/turret\/.*\.red$/i.test(file ?? '') && !/_impact[_.]/i.test(file)
    ? file.toLowerCase().replace(/\.red$/, '')
    : undefined;

/** 势力配方里炮台的分区 */
const TURRET_AREA = { areaType: 10 };

/** 炮台的四种材质各用势力的哪一种材质 */
const usage = (faction) => [1, 2, 3, 4].map((n) => faction[`materialUsageMtl${n}`] ?? n - 1);

/** 势力给炮台用的四种材质的名称 */
export function turretMaterials(faction, look) {
  const names = areaMaterials(faction, TURRET_AREA, look);
  return usage(faction).map((n) => names[n]);
}

/** 炮台没有自己的发光颜色，用主分区的 */
const glowOf = (faction) => {
  const type = faction.areaTypes?.Primary?.colorType;
  return type === undefined ? colorNamed(faction, 'Hull') : colorOf(faction, type);
};

const valuesOf = (effect) => [...(effect?.constParameters ?? []), ...(effect?.parameters ?? [])];

/**
 * 炮台的一个分区。配色用势力的；没有势力时用模型自带的。
 * @param areas 模型有几个分区
 * @param materials 材质名称 → 材质配方
 */
export function turretArea(tree, areas, { faction, look, materials = {} }) {
  const effect = tree.turretEffect;
  const own = valuesOf(effect);
  const names = faction ? turretMaterials(faction, look) : [];
  const base = (n) => ({
    parameters: own
      .filter(({ name }) => name.startsWith(`Mtl${n}`))
      .map(({ name, value }) => ({ name: name.slice(4), value })),
  });
  return {
    index: 0,
    count: areas,
    type: 'Turret',
    heat: false,
    patterned: false,
    // 埋在船体里的底座不画
    cut: tree.bottomClipHeight ?? 0,
    materials: [0, 1, 2, 3].map((i) => {
      const chosen = materials[names[i]];
      return materialValues({
        // 势力的材质没写的，用模型自带的
        parameters: [...base(i + 1).parameters, ...(chosen?.parameters ?? [])],
      });
    }),
    glow: faction
      ? glowOf(faction)
      : rgb(own.find(({ name }) => name === 'GeneralGlowColor')?.value),
    textures: texturesOf(
      (effect?.resources ?? []).map(({ name, resourcePath }) => ({
        name,
        resFilePath: resourcePath,
      })),
    ),
  };
}

const named = (list, name) => (list ?? []).find((entry) => entry.name === name);
const valueOf = (effect, name) => named(valuesOf(effect), name)?.value;
const pathOf = (effect, name) => named(effect.resources, name)?.resourcePath;

/** 地面上的一层：颜色，重复铺开的图案，和从中间往外淡出的遮罩 */
const layerOf = ({ effect }) => ({
  color: valueOf(effect, 'DiffuseColor'),
  map: pathOf(effect, 'DiffuseMap1'),
  repeat: valueOf(effect, 'TextureTransform1')[2],
  fade: pathOf(effect, 'DiffuseMap2'),
});

/** 展示场景 → 预览要用的数据 */
export function stageOf(scene, ship) {
  const effect = scene.backgroundEffect;
  const [floor] = ship.children;
  return {
    sky: pathOf(effect, 'NebulaMap'),
    tint: rgb(valueOf(effect, 'Tint')),
    // 环境贴图是 `…/c03_cube_refl.dds`，和舰船预览一样换成同一片星云的低清版
    reflection: scene.envMapResPath.toLowerCase().replace(/_refl\.dds$/, '_lowdetail.dds'),
    size: floor.scaling[0],
    plane: layerOf(floor.mesh.transparentAreas[0]),
    grid: layerOf(floor.mesh.additiveAreas[0]),
  };
}

/** `locator_turret_3a` → 前缀、第几个位置、第几门 */
const MOUNT = /^(locator_[a-z]+_)(\d+)([a-z])$/i;

/** 船体配方里的安装位置；`transform` 是整个变换，缩放由画的一方去掉 */
export const mountsOf = (hull) =>
  (hull.locatorTurrets ?? []).flatMap(({ name, transform }) => {
    const [, prefix, number] = MOUNT.exec(name) ?? [];
    if (!prefix) return [];
    return { name, prefix, number: Number(number), transform: transform ?? IDENTITY };
  });
const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
