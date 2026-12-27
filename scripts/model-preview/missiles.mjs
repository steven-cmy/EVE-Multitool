/**
 * 导弹、炸弹的弹体，像游戏里预览弹药那样竖放在地面上。纯函数。
 *
 * 飞行中的弹体在配方里只有一个单位立方体、长度和半径，形状在着色器里，读不到。能找到的模型有三种来源：
 * 自己的文件；发射器的模型里装着的那一枚；都没有的用客户端里通用的一枚，按配方的长度和半径缩放。
 */

/** 弹药写的是命中效果，飞行中的弹体在同一个目录里 */
export const missileFile = (file) => {
  const [, folder, name] =
    /^(res:\/dx9\/model\/turret\/(?:launcher|structure)\/([a-z]+)\/)\2_impact(?:_\w+)?\.red$/i.exec(
      file ?? '',
    ) ?? [];
  return folder && `${folder}${name}_missile`.toLowerCase();
};

/** 客户端里单独的一枚导弹，名称是重型导弹 */
export const COMMON = {
  geometry: 'res:/graphics/generic/custom/heavymissile/heavy_missile_t1.gr2',
  albedo: 'res:/graphics/generic/custom/heavymissile/heavy_missile_t1_d.dds',
  /** 它对应的弹体配方，别的导弹按两份配方的比例缩放 */
  recipe: 'res:/dx9/model/turret/launcher/heavy/heavy_missile',
};

/**
 * 发射器的模型里哪根骨骼带着弹体，弹头朝哪边。炸弹是完整的，另外四种没有藏在发射器里的尾段。
 * 轻型和重型攻击导弹的发射器里只有弹头，火箭的没有，不用。
 */
const LOADED = {
  bomb: { bone: 'Bomb1', nose: 'z' },
  cruise: { bone: 'Deploy_missile_1', nose: 'y' },
  torpedo: { bone: 'Deploy_missile_1', nose: 'y' },
  citadelcruise: { bone: 'Deploy_missile_1', nose: 'y' },
  citadeltorpedo: { bone: 'Deploy_missile_1', nose: 'y' },
};
export const loadedIn = (missile) => LOADED[/([a-z]+)_missile$/.exec(missile)[1]];

/** 每个顶点的数据依次有几个数：位置、法线、切线、贴图坐标、骨骼 */
const SIZES = [3, 3, 4, 2, 1];

/**
 * 竖起来：弹头朝上，底部贴着地面，左右居中。没有用到的顶点去掉。
 * @param nose 弹头原来朝哪根轴的正方向
 * @param scale 长度和粗细各放大多少倍
 */
export function stand({ data, info }, nose, scale = { length: 1, width: 1 }) {
  const { vertices, indices } = info;
  const width = SIZES.reduce((sum, size) => sum + size, 0);
  const old = new Float32Array(data.slice(0, vertices * width * 4).buffer);
  const start = vertices * width * 4;
  const faces = new Uint32Array(data.slice(start, start + indices * 4).buffer);
  const used = [...new Set(faces)];
  const place = new Map(used.map((from, to) => [from, to]));
  const upright = ([x, y, z]) => (nose === 'z' ? [x, z, -y] : [x, y, z]);

  const floats = new Float32Array(used.length * width);
  let from = 0;
  let to = 0;
  const parts = SIZES.map((size) => {
    const part = floats.subarray(to, to + used.length * size);
    used.forEach((vertex, i) => {
      const at = from + vertex * size;
      part.set(old.subarray(at, at + size), i * size);
    });
    from += vertices * size;
    to += used.length * size;
    return part;
  });
  const [position, normal, tangent, , bone] = parts;
  bone.fill(0);
  const low = [Infinity, Infinity, Infinity];
  const high = [-Infinity, -Infinity, -Infinity];
  used.forEach((_, i) => {
    const [x, y, z] = upright(position.subarray(i * 3, i * 3 + 3));
    const at = [x * scale.width, y * scale.length, z * scale.width];
    position.set(at, i * 3);
    at.forEach((value, k) => {
      low[k] = Math.min(low[k], value);
      high[k] = Math.max(high[k], value);
    });
    const [nx, ny, nz] = upright(normal.subarray(i * 3, i * 3 + 3));
    const out = [nx / scale.width, ny / scale.length, nz / scale.width];
    const size = Math.hypot(...out) || 1;
    normal.set(
      out.map((value) => value / size),
      i * 3,
    );
    tangent.set(upright(tangent.subarray(i * 4, i * 4 + 3)), i * 4);
  });
  const shift = [-(low[0] + high[0]) / 2, -low[1], -(low[2] + high[2]) / 2];
  for (let i = 0; i < position.length; i++) position[i] += shift[i % 3];

  const moved = new Uint8Array(floats.byteLength + indices * 4);
  moved.set(new Uint8Array(floats.buffer));
  moved.set(new Uint8Array(faces.map((vertex) => place.get(vertex)).buffer), floats.byteLength);
  return { data: moved, info: { ...info, vertices: used.length } };
}

/** 通用的那一枚的分区：只有一张贴图，没有材质 */
export const plainArea = (albedo) => {
  const material = {
    diffuse: [1, 1, 1],
    fresnel: [0.04, 0.04, 0.04],
    dust: [0, 0, 0],
    gloss: 0.4,
  };
  return {
    index: 0,
    count: 1,
    type: 'Missile',
    heat: false,
    patterned: false,
    materials: [material, material, material, material],
    glow: [0, 0, 0],
    textures: { albedo },
  };
};
