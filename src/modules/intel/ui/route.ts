import type { EntityKind } from '../domain/stats';

export const intelRoute = (kind: EntityKind, id: number) => ({
  name: kind === 'character' ? 'intel' : `intel-${kind}`,
  params: { id },
});

/** 实体页里某艘船的详情页 */
export const intelShipRoute = (kind: EntityKind, id: number, type: number) => ({
  name: `intel-${kind}-ship`,
  params: { id, type },
});

/** zKillboard 上该实体的页面 */
export const zkillEntityLink = (kind: EntityKind, id: number) =>
  `https://zkillboard.com/${kind}/${id}/`;

/** zKillboard 上一封击杀的页面 */
export const zkillKillLink = (killmailID: number) => `https://zkillboard.com/kill/${killmailID}/`;
