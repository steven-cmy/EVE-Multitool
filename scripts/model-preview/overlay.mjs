/**
 * 盖在整艘船上的一层（2026 冬季涂装的冰霜）：船体控制器启动后把船体网格用另一套着色器再画一遍。
 * 着色器没有公开，各个参数的用途是推断，见 materials.ts 的 `overlayMaterial`。
 */
import { link, restingState, variablesOf } from './effects.mjs';
import { four } from './math.mjs';

const SHADER = /\/fx3dv5\.fx$/i;

/** 控制器停下来以后盖着哪几层；只在特定场合才盖的（例如加速门拒绝时的提示）不会走到 */
function overlayPaths(file) {
  return link(file).controllers.flatMap(({ controller }) => {
    const variables = variablesOf(controller, {});
    return (controller.stateMachines ?? []).flatMap((machine) =>
      (restingState(machine, variables, () => {})?.actions ?? []).flatMap(({ _type, path }) =>
        _type === 'Tr2ActionOverlay' && path ? [path.replace(/\.red$/i, '')] : [],
      ),
    );
  });
}

function layerOf(effect, hull) {
  const values = Object.fromEntries(
    [...(effect.constParameters ?? []), ...(effect.parameters ?? [])].map((p) => [p.name, p.value]),
  );
  const maps = Object.fromEntries(
    (effect.resources ?? []).map((map) => [map.name, map.resourcePath]),
  );
  const value = (name, fallback = [0, 0, 0, 0]) => four(values[name], fallback);
  const [along, across] = value('Layer3Transform');
  return {
    /** 贴图铺在贴着船体外形的椭球里，中心和三个半轴 */
    center: (hull.shapeEllipsoidCenter ?? [0, 0, 0]).slice(0, 3),
    reach: (hull.shapeEllipsoidRadius ?? [1, 1, 1]).slice(0, 3),
    color: value('BaseColor', [1, 1, 1, 1]).slice(0, 3),
    fresnel: value('FresnelFactors').slice(0, 3),
    scales: [value('Layer1Transform')[0], value('Layer2Transform')[0]],
    mask: {
      center: value('Layer3Center').slice(0, 3),
      scale: [along, across],
      offset: value('Layer3Scroll').slice(2, 4),
    },
    textures: { volume: maps.LayerAllMap, mask: maps.LayerMaskMap },
  };
}

/**
 * @param groups 势力打开了哪些可见分组
 * @param black 按路径读一份配方，不带扩展名
 */
export async function overlaysOf(hull, groups, black) {
  // 所有船共用的控制器不看，它们的覆盖层都要等游戏里发生了什么
  const own = (hull.controllers ?? []).filter(
    ({ visibilityGroup = 'primary' }) =>
      visibilityGroup !== 'primary' && groups.has(visibilityGroup),
  );
  const paths = await Promise.all(
    own.map(async ({ path }) => overlayPaths(await black(path.replace(/\.red$/i, '')))),
  );
  const overlays = await Promise.all(paths.flat().map(black));
  return overlays
    .flatMap(({ additiveEffects = [] }) => additiveEffects)
    .filter(({ effectFilePath = '' }) => SHADER.test(effectFilePath))
    .map((effect) => layerOf(effect, hull));
}
