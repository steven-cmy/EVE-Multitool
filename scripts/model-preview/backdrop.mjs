/**
 * 客户端的两种默认背景：预览场景的星云，和信息窗口的暗色底加势力徽标。纯函数，输入是解码后的配方。
 */

/** 预览场景的星云，取清晰度低的那张：`…/universe/m01_cube_lowdetail.dds` */
export function previewSky(scene) {
  const map = (scene.backgroundEffect?.resources ?? []).find(({ name }) => name === 'NebulaMap');
  const [, name] = /^(.+_cube)\.dds$/i.exec(map?.resourcePath ?? '') ?? [];
  return name && `${name.toLowerCase()}_lowdetail.dds`;
}

const named = (list, name) => (list ?? []).find((entry) => entry.name === name);
const valueOf = (effect, name) =>
  (named(effect.parameters, name) ?? named(effect.constParameters, name))?.value;
const colorIn = (effect) => (valueOf(effect, 'DiffuseColor') ?? [0, 0, 0]).slice(0, 3);
const isLayers = ({ effect }) => /ubershader\.fx$/i.test(effect?.effectFilePath ?? '');

/**
 * 信息窗口背景。它始终在镜头前同一处，位置和大小换算成视线的正切值：0 是正前方，1 是偏 45 度。
 * 没有徽标的势力只有一团光。
 */
export function backdropOf(tree) {
  const board = named(tree.objects, 'Background_Logo');
  const place = (board?.transformModifiers ?? []).find(
    ({ _type }) => _type === 'EveChildModifierSRT',
  );
  if (!place) return undefined;
  const [x, y, z] = place.translation;
  const scale = place.scaling[0];
  const at = (mesh) => [x / -z, (y + (mesh.translation?.[1] ?? 0) * scale) / -z];
  const size = (mesh) => (scale * (mesh.scaling?.[0] ?? 1)) / -z;
  const layers = (mesh) => mesh?.mesh?.additiveAreas?.find(isLayers)?.effect;
  const logo = named(board.objects, 'Background_Logo_Mesh');
  const glow = named(board.objects, 'Flare_01');
  const effect = layers(logo);
  const map = named(effect?.resources, 'DiffuseMap1')?.resourcePath;
  return {
    ...(map && { logo: { map, at: at(logo), size: size(logo), color: colorIn(effect) } }),
    ...(layers(glow) && {
      glow: { at: at(glow), size: size(glow), color: colorIn(layers(glow)) },
    }),
  };
}

/** 没有这一层的势力用的：文件里没有写，是我们定的 */
const PLAIN_REFLECTION = {
  map: 'res:/dx9/scene/universe/g01_cube_lowdetail.dds',
  strength: 1.55,
};

/** 绑在 `target` 的 `attribute` 上的曲线，播完以后的值 */
function settled(tree, target, attribute) {
  const is = (value, node) => value === node || (value?._ref ?? value?._id) === node._id;
  for (const { curves = [], bindings = [] } of tree.curveSets ?? []) {
    const bound = bindings.find(
      ({ destinationObject, destinationAttribute }) =>
        destinationAttribute === attribute &&
        target._id !== undefined &&
        is(destinationObject, target),
    );
    const { sourceObject } = bound ?? {};
    const curve = sourceObject?.keys
      ? sourceObject
      : curves.find((entry) => entry._id !== undefined && is(sourceObject, entry));
    const last = curve?.keys?.[curve.keys.length - 1];
    if (last) return (last.value ?? 0) * (bound.scale ?? 1) + (bound.offset ?? 0);
  }
  return undefined;
}

/** 信息窗口里映在船体上的星云，只反光、不显示。清晰度取低的那张 */
export function reflectionOf(tree) {
  const layer = named(tree.objects, 'BackgroundNebula_ReflectionOnly');
  const meshes = [layer, ...(layer?.objects ?? [])].map((node) => node?.mesh);
  const effect = meshes
    .flatMap((mesh) => mesh?.opaqueAreas ?? [])
    .map((area) => area.effect)
    .find((entry) => named(entry?.resources, 'ReflectionMap'));
  const [, name] =
    /^(.+)\.dds$/i.exec(named(effect?.resources, 'ReflectionMap')?.resourcePath ?? '') ?? [];
  if (!name) return PLAIN_REFLECTION;
  const factors = named(effect.parameters, 'ReflectionFactors');
  const strength =
    (factors && settled(tree, factors, 'value.x')) ?? valueOf(effect, 'ReflectionFactors')?.[0];
  return {
    map: `${name.toLowerCase()}_lowdetail.dds`,
    strength: Number((strength ?? PLAIN_REFLECTION.strength).toPrecision(5)),
  };
}
