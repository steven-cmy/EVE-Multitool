import type { HullOverlay } from '../../src/modules/items/ui/preview/modelApi';

type Source = Record<string, unknown>;

/**
 * @param groups 势力打开了哪些可见分组
 * @param black 按路径读一份配方，不带扩展名
 */
export function overlaysOf(
  hull: Source,
  groups: Set<string>,
  black: (path: string) => Promise<object>,
): Promise<HullOverlay[]>;
