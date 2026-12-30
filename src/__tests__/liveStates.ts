/** 测试用：把特效跑到稳定的样子，只留看得见的 */
import { effectsOf, hasGate, locatorsOf, unseen } from '../../scripts/model-preview/effects.mjs';
import { glowsOf } from '../../scripts/model-preview/glows.mjs';
import { createLive, type LiveSource } from '../../scripts/model-preview/live.mjs';
import type { EffectState } from '@/modules/items/ui/preview/modelApi';

type Source = Record<string, unknown>;
interface Flying {
  docked?: boolean;
  warping?: boolean;
  speed?: number;
  gateOff?: boolean;
  kills?: number;
}

export const liveOf = (
  sources: LiveSource[],
  hull: Source = {},
  faction: Source = { colorSet: {} },
  variables: Record<string, number> = {},
) =>
  createLive({
    sources,
    size: (hull.boundingSphere as number[] | undefined)?.[3] ?? 0,
    locators: locatorsOf(hull),
    faction,
    variables,
    glows: glowsOf(hull, faction, new Set(['primary'])),
    disconnected: variables.InvasionState! > 0,
  });

const visible = (state: EffectState): EffectState =>
  Object.fromEntries(
    Object.entries(state).map(([list, items]) => [
      list,
      (items as object[]).filter((item) => !unseen(item)),
    ]),
  ) as unknown as EffectState;

export const settled = (
  { docked, warping, speed, gateOff, kills }: Flying,
  ...args: Parameters<typeof liveOf>
): EffectState => {
  const live = liveOf(...args);
  live.stage(warping ? 'WarpLoop' : 'NormalLoop', gateOff);
  live.fly({ docked, warping, speed });
  if (kills) live.kill(kills);
  live.step(0);
  return visible(live.read());
};

/** 几种稳定的样子。`still` 是系内地图打包用的那一份；没有启动曲线的没有 `gateOff` */
export const effectStates = (
  placed: LiveSource[],
  hull: Source,
  faction: Source,
  groups: Set<string>,
  variables: Record<string, number> = {},
) => {
  const at = (flying: Flying) => settled(flying, placed, hull, faction, variables);
  const gate = !(variables.InvasionState! > 0) && placed.some(({ tree }) => hasGate(tree));
  return {
    still: effectsOf(placed, hull, faction, groups, variables),
    docked: at({ docked: true }),
    moving: at({ speed: 1 }),
    warp: at({ warping: true }),
    ...(gate && { gateOff: at({ gateOff: true }) }),
  };
};
