import { SKILL_CATEGORY } from '@/core/modules/typeTabs';

/**
 * 能不能在游戏的技能窗口里直接购买。SDE 和客户端都没有这个字段，规则来自 EVE University Wiki
 * （https://wiki.eveuniversity.org/Skillbook_Program_Seeded_Price）：只有 NPC 在市场上卖的技能书能买，
 * 价格总是比 NPC 市场价高 30%。所以看已发布的技能现在有没有 NPC 卖单；和游戏里对出不同时只改下面这张例外表。
 */
export interface DirectExceptions {
  /** 能直接购买，但没有 NPC 卖单的技能 */
  add: ReadonlySet<number>;
  /** 有 NPC 卖单，但不能直接购买的技能 */
  remove: ReadonlySet<number>;
}
/** 直接购买比 NPC 市场价贵多少，出处同上；wiki 的价格表是手工更新的，所以按现在的卖单乘出来 */
export const DIRECT_MARKUP = 0.3;
export const directPrice = (npcPrice: number) =>
  Math.round(npcPrice * (1 + DIRECT_MARKUP) * 100) / 100;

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
