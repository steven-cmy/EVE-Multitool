/**
 * 恒星、行星、卫星的配方 → 预览要用的平铺清单。纯函数。
 *
 * 客户端的配方是一棵树：容器套容器，最里面是网格，网格的每个分区用一个着色器画一层。
 * 这里把树摊平，每一层写明着色器、网格、位置、参数和贴图；怎么画由页面决定。
 * 粒子不做，只给低画质用的替代品不收。
 */
import { compose, multiply } from './effects.mjs';

const IDENTITY = compose();
/** 分区所在的列表 → 怎么和后面的画面混合 */
const BLENDS = { opaqueAreas: 'solid', transparentAreas: 'over', additiveAreas: 'add' };
/** `displayFilter` 是 0 的只在低画质显示 */
const LOW_ONLY = 0;
/** EveTransform.modifier：跟着镜头走（画在天空里，走不近）、正对镜头 */
const WITH_CAMERA = 2;
const FACE_CAMERA = 3;

const isObject = (value) => typeof value === 'object' && value !== null;
const fileName = (path) => path.slice(path.lastIndexOf('/') + 1).toLowerCase();

/** 把 `{ _ref }` 换成它指的那个对象 */
function link(root) {
  const byId = new Map();
  const visit = (node, act) => {
    if (!isObject(node)) return;
    act(node);
    for (const child of Object.values(node)) visit(child, act);
  };
  visit(root, (node) => node._id !== undefined && byId.set(node._id, node));
  return (value) => (value?._ref !== undefined ? byId.get(value._ref) : value);
}

function effectOf(effect) {
  const params = {};
  for (const { name, value } of [
    ...(effect.constParameters ?? []),
    ...(effect.parameters ?? []),
  ]) {
    if (typeof value === 'number') params[name] = [value];
    else if (Array.isArray(value)) params[name] = value;
  }
  const maps = {};
  for (const { name, resourcePath } of effect.resources ?? []) {
    if (/\.dds$/i.test(resourcePath ?? '')) maps[name] = resourcePath.toLowerCase();
  }
  const options = {};
  for (const { name, value } of effect.options ?? []) options[name] = value;
  return { shader: fileName(effect.effectFilePath).replace(/\.fx$/, ''), params, maps, options };
}

/** 虫洞效应的恒星画在天空里，永远离镜头一样远 */
export const isSkyBound = (tree) =>
  tree.modifier === WITH_CAMERA ||
  ['children', 'objects'].some((list) =>
    (tree[list] ?? []).some((node) => node?.modifier === WITH_CAMERA),
  );

/** @param tree 解码后的配方（.black） */
export function layersOf(tree) {
  const real = link(tree);
  const layers = [];

  const addMesh = (mesh, place, facing) => {
    if (!mesh?.geometryResPath) return;
    for (const [list, blend] of Object.entries(BLENDS)) {
      for (const item of mesh[list] ?? []) {
        const area = real(item);
        const effect = real(area?.effect);
        // 翻面的只有镜头在球里面时才看得到
        if (!effect?.effectFilePath || area.reversed) continue;
        layers.push({
          name: area.name ?? '',
          ...effectOf(effect),
          geometry: mesh.geometryResPath.toLowerCase(),
          mesh: mesh.meshIndex ?? 0,
          area: area.index ?? 0,
          count: area.count ?? 1,
          blend,
          matrix: place,
          ...(facing && { facing }),
        });
      }
    }
  };

  /** `facing`：正对镜头的那一级放在哪里，`place` 是它下面的变换 */
  const walk = (source, parent, above, group) => {
    const node = real(source);
    if (!isObject(node) || node.display === false || node.displayFilter === LOW_ONLY) return;
    let place = multiply(compose(node.translation, node.rotation, node.scaling), parent);
    let facing = above;
    const turns = (node.transformModifiers ?? []).some((item) =>
      /Billboard/.test(real(item)?._type ?? ''),
    );
    if (turns || node.modifier === FACE_CAMERA) {
      facing = multiply(compose(node.translation), parent);
      place = compose(undefined, node.rotation, node.scaling);
    }
    // 粒子的网格要跟着粒子走，单独画没有意义
    if (node._type !== 'EveChildParticleSystem') {
      const first = layers.length;
      addMesh(real(node.mesh), place, facing);
      for (const layer of layers.slice(first)) layer.group = group;
    }
    for (const list of ['effectChildren', 'objects', 'children']) {
      for (const child of node[list] ?? []) walk(child, place, facing, node.name ?? group);
    }
  };
  // 最外层的缩放是星系里的实际大小，预览里不用
  const { scaling: _size, ...root } = tree;
  walk(root, IDENTITY, undefined, '');
  return layers;
}

/** 只认恒星、行星、卫星的配方，免得拿来读别的 */
const BODY_FILE = /^res:\/dx9\/model\/(celestial\/sun|worldobject\/(sun|planet))\/[^?#]+\.(red|black)$/i;

/** SDE graphics 里登记的文件 → 客户端里实际的文件；不是天体的返回 undefined */
export const bodyFile = (graphicFile) =>
  BODY_FILE.test(graphicFile ?? '') ? graphicFile.replace(/\.red$/i, '.black') : undefined;
