import { computePilots } from '@/modules/battle-report/domain/pilots';
import { leadingParty } from '@/modules/battle-report/domain/teams';
import type { PartyKey } from '@/modules/battle-report/domain/sides';
import type { BattleKill } from '@/modules/battle-report/domain/types';
import type { useBrBase } from '@/modules/battle-report/ui/useBrBase';

/** 各联盟/军团在这批击杀里的参与人数 */
export function partyPilots(
  kills: BattleKill[],
  assignment: ReadonlyMap<PartyKey, string>,
): Map<PartyKey, number> {
  return new Map(
    [...computePilots(kills, assignment).values()].flatMap((side) =>
      side.groups.map((group) => [group.party, group.pilots] as const),
    ),
  );
}

/** 「某某团队」：有共同势力时用势力名，否则用人数最多的联盟/军团 */
export function teamName(
  side: { parties: readonly PartyKey[]; factionID?: number },
  pilots: ReadonlyMap<PartyKey, number>,
  partyName: (key: PartyKey) => string,
  i18n: ReturnType<typeof useBrBase>['i18n'],
): string {
  const lead = side.factionID
    ? `f:${side.factionID}`
    : leadingParty(side.parties, pilots, partyName);
  return i18n.t('br.detail.team', { name: lead ? partyName(lead) : '' });
}
