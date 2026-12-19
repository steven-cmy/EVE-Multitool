import { computePilots, type SideDamage } from '@/modules/battle-report/domain/pilots';
import { compareTeams, leadingParty } from '@/modules/battle-report/domain/teams';
import type { PartyKey } from '@/modules/battle-report/domain/sides';
import type { BattleKill } from '@/modules/battle-report/domain/types';
import type { useBrBase } from '@/modules/battle-report/ui/useBrBase';

interface TeamSide {
  id: string;
  parties: readonly PartyKey[];
  factionID?: number;
}

/**
 * 各团队的「某某团队」：有共同势力时用势力名，否则用人数最多的联盟/军团。
 * 默认名撞车的团队改用自己人数最多的联盟（没有联盟用军团），仍撞车再加上人数最多的军团，
 * 还撞车就按团队排序依次加 A、B、C。
 */
export function teamNames(
  sides: readonly TeamSide[],
  data: ReadonlyMap<string, SideDamage>,
  partyName: (key: PartyKey) => string,
  i18n: ReturnType<typeof useBrBase>['i18n'],
): Map<string, string> {
  const pilots = new Map(
    [...data.values()].flatMap((side) =>
      side.groups.map((group) => [group.party, group.pilots] as const),
    ),
  );
  const damage = new Map(
    [...data.values()].flatMap((side) =>
      side.groups.map((group) => [group.party, group.damage] as const),
    ),
  );
  const lead = (parties: readonly PartyKey[]) => {
    const party = leadingParty(parties, pilots, partyName, damage);
    return party ? partyName(party) : '';
  };
  const names = new Map(
    sides.map((side) => [
      side.id,
      side.factionID ? partyName(`f:${side.factionID}`) : lead(side.parties),
    ]),
  );
  /** 现在和别的团队同名的那些团队 */
  const clashing = () => {
    const all = [...names.values()];
    return sides.filter((side) => {
      const name = names.get(side.id);
      return all.indexOf(name!) !== all.lastIndexOf(name!);
    });
  };

  for (const side of clashing()) {
    const of = (prefix: string) => side.parties.filter((party) => party.startsWith(prefix));
    const alliances = of('a:');
    const corporations = of('c:');
    names.set(
      side.id,
      lead(alliances.length ? alliances : corporations.length ? corporations : side.parties),
    );
  }

  for (const side of clashing()) {
    const sizes = new Map<PartyKey, number>();
    const hits = new Map<PartyKey, number>();
    for (const pilot of data.get(side.id)?.pilots ?? []) {
      if (!pilot.corporationID) continue;
      const key = `c:${pilot.corporationID}`;
      sizes.set(key, (sizes.get(key) ?? 0) + 1);
      hits.set(key, (hits.get(key) ?? 0) + pilot.damage);
    }
    const largest = leadingParty([...sizes.keys()], sizes, partyName, hits);
    const name = names.get(side.id)!;
    if (largest && partyName(largest) !== name) {
      names.set(side.id, `${name} · ${partyName(largest)}`);
    }
  }

  const labels = new Map(
    [...names].map(([id, name]) => [id, i18n.t('br.detail.team', { name })] as const),
  );
  const size = (side: TeamSide) => ({ id: side.id, pilots: data.get(side.id)?.pilots.length ?? 0 });
  const used = new Map<string, number>();
  for (const side of clashing().sort((a, b) => compareTeams(size(a), size(b)))) {
    const name = names.get(side.id)!;
    const index = used.get(name) ?? 0;
    used.set(name, index + 1);
    const letter = String.fromCharCode(65 + index);
    labels.set(side.id, i18n.t('br.detail.teamLettered', { team: labels.get(side.id)!, letter }));
  }
  return labels;
}

export const teamNamesOfKills = (
  sides: readonly TeamSide[],
  kills: BattleKill[],
  assignment: ReadonlyMap<PartyKey, string>,
  partyName: (key: PartyKey) => string,
  i18n: ReturnType<typeof useBrBase>['i18n'],
): Map<string, string> => teamNames(sides, computePilots(kills, assignment), partyName, i18n);
