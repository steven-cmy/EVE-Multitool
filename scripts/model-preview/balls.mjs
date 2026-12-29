/**
 * 星系内地图上的行星、卫星和恒星：一个球加一张低清贴图。
 *
 * 花纹是 SDE 里这颗天体自己的 heightMap1（恒星用配方里的表面贴图），颜色是它自己配方里的几种颜色。
 * 云、大气、光环、起伏都不做，留给预览。
 */

/** 配方里的颜色，从花纹的暗处到亮处 */
const TINTS = {
  'simplemoon.fx': ['Ramp3', 'Ramp2', 'Ramp1'],
  'iceplanet.fx': ['IceRampColorLow', 'IceRampColorMiddle', 'IceRampColorHigh'],
  'lavaplanet.fx': ['LavaColor1', 'Mid', 'High'],
  'earthlikeplanet.fx': ['WaterColor', 'FillTint', 'mountainTint'],
  'sandstormplanet.fx': ['mountainTint', 'FillTint', 'EquatorTint'],
  'oceanplanet.fx': ['WaterColor', 'WaterColor', 'shallowWaterColor'],
  'thunderstormplanet.fx': ['CloudsColor', 'PlanetColor', 'PlanetColor'],
  // 花纹的红、绿、蓝各是一种颜色的比例
  'gasgiant.fx': ['ringColor1', 'ringColor2', 'ringColor3'],
};
const KIND = { 'gasgiant.fx': 'bands', 'lavaplanet.fx': 'lava' };

const FOLDER =
  /^res:\/dx9\/model\/(worldobject\/planet|celestial\/sun)\/[\w/-]+\.(red|black|dds)$/i;

/** graphics 里的路径 → 能读的文件；不是天体的返回 undefined */
export const ballFile = (file) =>
  FOLDER.test(file ?? '') ? file.replace(/\.red$/i, '.black') : undefined;

/** 配方里第一个认识的着色器 */
function effectIn(value) {
  if (!value || typeof value !== 'object') return undefined;
  const name = value.effectFilePath?.split('/').pop().toLowerCase();
  if (name && (TINTS[name] || name === 'sunsurface.fx')) return { name, effect: value };
  for (const item of Object.values(value)) {
    const found = effectIn(item);
    if (found) return found;
  }
  return undefined;
}

/** 亮度超过 1 的按比例压回来，保住色相 */
const tint = ([r = 0, g = 0, b = 0]) => {
  const top = Math.max(1, r, g, b);
  return [r / top, g / top, b / top];
};

/**
 * @param tree 配方
 * @param pattern 花纹贴图；恒星不用传
 */
export function ballOf(tree, pattern) {
  const found = effectIn(tree);
  if (!found) return undefined;
  const { name, effect } = found;
  if (name === 'sunsurface.fx') {
    const maps = Object.fromEntries((effect.resources ?? []).map((r) => [r.name, r.resourcePath]));
    if (!maps.FlowMap || !maps.ColorRampMap) return undefined;
    return { kind: 'star', map: maps.FlowMap, ramp: maps.ColorRampMap, tints: [] };
  }
  if (!pattern) return undefined;
  const values = Object.fromEntries(
    [...(effect.parameters ?? []), ...(effect.constParameters ?? [])].map((p) => [p.name, p.value]),
  );
  // 水面高度接近 0 的没有水，低处是植被的颜色
  const dry = name === 'earthlikeplanet.fx' && (values.CoverageFactors?.[0] ?? 1) < 0.05;
  return {
    kind: KIND[name] ?? 'height',
    map: pattern,
    tints: TINTS[name].map((key) =>
      tint(values[dry && key === 'WaterColor' ? 'VegetationTint' : key] ?? []),
    ),
  };
}

const BLOCK = { DXT1: 8, DXT3: 16, DXT5: 16, ATI1: 8, BC4U: 8, ATI2: 16, BC5U: 16 };
const MAGIC = 0x20534444;

/** DX10 头里的格式（DXGI）：每个 4×4 块多少字节；别的格式不认 */
const dxgiBlock = (format) =>
  [71, 72, 80, 81].includes(format)
    ? 8
    : [74, 75, 77, 78, 83, 84, 95, 96, 98, 99].includes(format)
      ? 16
      : undefined;

/**
 * 去掉 DDS 里比 `max` 大的几级，只留小的。整个文件在 CCP 那边是压缩着的，没法只下载小的那几级。
 * 没有缩小图的、立体的和不认识的格式原样返回。
 * @param {Uint8Array} body
 */
export function shrinkDds(body, max) {
  const head = new DataView(body.buffer, body.byteOffset, body.byteLength);
  if (body.byteLength < 148 || head.getUint32(0, true) !== MAGIC) return body;
  let [height, width] = [head.getUint32(12, true), head.getUint32(16, true)];
  let mips = head.getUint32(28, true);
  const code = String.fromCharCode(...body.subarray(84, 88));
  const bits = head.getUint32(88, true);
  // 立体贴图、立方体贴图
  if (head.getUint32(112, true)) return body;
  const extended = code === 'DX10';
  // 扩展头里写的：不是二维的、立方体的、几张叠在一起的
  if (
    extended &&
    (head.getUint32(132, true) !== 3 ||
      head.getUint32(136, true) & 4 ||
      head.getUint32(140, true) > 1)
  )
    return body;
  const start = extended ? 148 : 128;
  const block = extended ? dxgiBlock(head.getUint32(128, true)) : BLOCK[code];
  if (!block && !(head.getUint32(84, true) === 0 && bits)) return body;
  let offset = start;
  while (mips > 1 && Math.max(width, height) > max) {
    offset += block
      ? Math.ceil(width / 4) * Math.ceil(height / 4) * block
      : (width * height * bits) / 8;
    width = Math.max(1, width >> 1);
    height = Math.max(1, height >> 1);
    mips--;
  }
  // 文件比头里写的短，也原样返回
  if (offset === start || offset >= body.byteLength) return body;
  const small = new Uint8Array(start + body.byteLength - offset);
  small.set(body.subarray(0, start));
  small.set(body.subarray(offset), start);
  const next = new DataView(small.buffer);
  next.setUint32(12, height, true);
  next.setUint32(16, width, true);
  next.setUint32(28, mips, true);
  return small;
}
