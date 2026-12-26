/**
 * 恒星的镜头光晕（EveLensflare）→ 平铺清单。纯函数。
 *
 * 配方里每一片是一个着色器分区；几条曲线按恒星在屏幕上的位置（离中心、离边缘多远，角度）改它的参数。
 * 遮挡和随距离变小的规则在 CCP 开源的 trinity 里（EveLensflare.cpp、EveOccluder.cpp，MIT）。
 */
const CURVES = {
  distanceToEdgeCurves: 'edge',
  distanceToCenterCurves: 'center',
  radialAngleCurves: 'angle',
  xDistanceToCenter: 'x',
  yDistanceToCenter: 'y',
};
const COMPONENTS = { x: 0, y: 1, z: 2, w: 3 };
const FLARE = 'lensflare.fx';

/**
 * 恒星的外形文件 → 光晕的文件。SDE 没有写对应关系，但两边用同样的名字：sun_yellow_small_01a ↔ yellow_small。
 */
export function flareFile(sunFile) {
  const name = /\/sun\/(?:\w+\/)?([\w]+)\.(red|black)$/i.exec(sunFile ?? '')?.[1].toLowerCase();
  if (!name) return undefined;
  const special = {
    sun_blue_kspace_triglavian_01a: 'sun_kspace_triglavian_01a_fromblue',
    sun_yellow_kspace_triglavian_01a: 'sun_kspace_triglavian_01b_fromyellow',
  }[name];
  return `res:/fisfx/lensflare/${special ?? name.replace(/^sun_/, '').replace(/_\d+[a-z]$/, '')}.black`;
}

export function flareOf(tree) {
  const parts = [];
  /** 参数对象的编号 → 它是哪一片的哪个参数 */
  const owners = new Map();
  for (const area of tree.mesh?.additiveAreas ?? []) {
    const { effect } = area;
    if (!effect?.effectFilePath?.toLowerCase().endsWith(FLARE)) continue;
    const params = {};
    for (const item of [...(effect.constParameters ?? []), ...(effect.parameters ?? [])]) {
      params[item.name] = Array.isArray(item.value) ? item.value : [item.value];
      if (item._id !== undefined) owners.set(item._id, { part: parts.length, param: item.name });
    }
    const maps = {};
    for (const { name, resourcePath } of effect.resources ?? []) {
      if (/\.dds$/i.test(resourcePath ?? '')) maps[name] = resourcePath.toLowerCase();
    }
    parts.push({ name: area.name ?? '', area: area.index ?? 0, params, maps });
  }
  const curves = [];
  for (const [list, by] of Object.entries(CURVES)) {
    for (const curve of tree[list] ?? []) {
      const targets = (tree.bindings ?? []).flatMap((binding) => {
        const to = owners.get(binding.destinationObject?._ref);
        const at = COMPONENTS[binding.destinationAttribute?.split('.')[1]];
        return curve._id !== undefined && binding.sourceObject?._ref === curve._id && to
          ? [{ ...to, at: at ?? 0 }]
          : [];
      });
      if (targets.length === 0) continue;
      const keys = (curve.keys ?? []).map((key) => [
        key.time ?? 0,
        key.value ?? 0,
        key.leftTangent ?? 0,
        key.rightTangent ?? 0,
        key.interpolation ?? 1,
      ]);
      curves.push({ by, keys, targets });
    }
  }
  return { geometry: tree.mesh?.geometryResPath?.toLowerCase(), parts, curves };
}
