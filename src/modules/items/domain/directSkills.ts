import { SKILL_CATEGORY } from '@/core/modules/typeTabs';

/**
 * 能不能在游戏的技能窗口里直接购买。SDE 和客户端都没有这个字段，按规律推断：
 * 已发布的技能，并且现在有 NPC 卖单。和游戏里对出不同时只改下面这张例外表。
 */
export interface DirectExceptions {
  /** 能直接购买，但没有 NPC 卖单的技能 */
  add: ReadonlySet<number>;
  /** 有 NPC 卖单，但不能直接购买的技能 */
  remove: ReadonlySet<number>;
}
const EXCEPTIONS: DirectExceptions = { add: new Set(), remove: new Set() };

export const isDirectSkill = (
  type: { typeID: number; published: boolean },
  categoryID: number | undefined,
  npcSelling: boolean,
  { add, remove }: DirectExceptions = EXCEPTIONS,
): boolean =>
  type.published &&
  categoryID === SKILL_CATEGORY &&
  !remove.has(type.typeID) &&
  (npcSelling || add.has(type.typeID));
