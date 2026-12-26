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
