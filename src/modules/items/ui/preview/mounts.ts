import type { TurretMount } from './modelApi';

/** 装在高槽里的一件装备：第几个高槽（从 1 数），和它的模型装在哪种位置上 */
export interface Fitted {
  slot: number;
  /** `locator_turret_` 这样的名称 */
  locator: string;
}

const PLAIN = 'locator_turret_';

/**
 * 每件装备装在船体的哪几个位置上；没有位置的是空的。规则和客户端一样
 * （carbonengine/trinity 的 EveMobile::RebuildTurretPositions）：普通炮台按高槽的编号；
 * 发射器、旗舰炮台等有专门位置的依次往后排，船上没有这种位置、位置用完时改用普通炮台的。
 */
export function placeTurrets(mounts: TurretMount[], fitted: Fitted[]): TurretMount[][] {
  const total = new Map<string, number>();
  for (const { prefix, number } of mounts) {
    total.set(prefix, Math.max(number, total.get(prefix) ?? 0));
  }
  const used = new Map<string, number>();
  return fitted.map(({ slot, locator }) => {
    const free = (prefix: string) => (used.get(prefix) ?? 0) < (total.get(prefix) ?? 0);
    const prefix = locator !== PLAIN && free(locator) ? locator : PLAIN;
    // 客户端里专门位置的装备找不到自己的位置时，普通位置也用满了就不画
    if (locator !== PLAIN && prefix === PLAIN && !free(PLAIN)) return [];
    const count = (used.get(prefix) ?? 0) + 1;
    used.set(prefix, count);
    const number = prefix === PLAIN ? slot : count;
    return mounts.filter((mount) => mount.prefix === prefix && mount.number === number);
  });
}
