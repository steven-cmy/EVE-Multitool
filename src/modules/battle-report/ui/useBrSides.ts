import { type PartyKey, OTHER_SIDE } from '@/modules/battle-report/domain/sides';
import { compareTeams } from '@/modules/battle-report/domain/teams';
import { partyPilots, teamName } from '@/modules/battle-report/ui/useTeamName';
import type { UnitLink } from '@/modules/battle-report/domain/battle';
import type { SideStats } from '@/modules/battle-report/domain/stats';
import { computed } from 'vue';
import { useBrUnits } from '@/modules/battle-report/ui/useBrUnits';
import { useBrBase } from '@/modules/battle-report/ui/useBrBase';
import { useBrNames } from '@/modules/battle-report/ui/useBrNames';

export interface Row {
  id: string;
  label: string;
  parties: string;
  partyKeys: PartyKey[];
  stats: SideStats;
  ships: { typeID: number; flown: number; lost: number }[];
}

export type BrSidesDeps = Pick<
  ReturnType<typeof useBrUnits>,
  'current' | 'unitKey' | 'currentUnit'
> &
  Pick<ReturnType<typeof useBrBase>, 'manual' | 'i18n'> &
  Pick<ReturnType<typeof useBrNames>, 'partyName'>;

export function useBrSides(deps: BrSidesDeps) {
  const { current, unitKey, currentUnit, manual, i18n, partyName } = deps;
  /** 下拉里的"新建一方"：落到下一个没用过的 side-N */
  const NEW_SIDE = '__new';
  const nextSideId = (assignment: ReadonlyMap<PartyKey, string>): string => {
    let max = 0;
    for (const id of assignment.values()) {
      const n = /^side-(\d+)$/.exec(id)?.[1];
      if (n) max = Math.max(max, Number(n));
    }
    return `side-${max + 1}`;
  };
  const moveParty = (party: PartyKey, target: string) => {
    const entry = current.value;
    if (!entry) return;
    const next = new Map(entry.analysis.assignment);
    const sideId = target === NEW_SIDE ? nextSideId(next) : target;
    next.set(party, sideId);
    manual.value = new Map(manual.value).set(unitKey(entry.unit), next);
  };
  const resetSides = () => {
    const unit = currentUnit.value;
    if (!unit) return;
    const next = new Map(manual.value);
    next.delete(unitKey(unit));
    manual.value = next;
  };

  const linkText = (link: UnitLink): string => {
    const kind = i18n.t(`br.links.kind.${link.kind}`, {
      jumps: link.jumps ?? 0,
      ly: (link.lightYears ?? 0).toFixed(1),
    });
    return i18n.t('br.links.line', {
      kind,
      confidence: i18n.t(`br.links.confidence.${link.confidence}`),
      overlap: Math.round(link.overlap * 100),
      gap: Math.round(link.gapMs / 60_000),
    });
  };

  const MAX_PARTIES = 5;
  const rows = computed<Row[]>(() => {
    const entry = current.value;
    if (!entry) return [];
    const { analysis } = entry;
    const ids = [...analysis.sides.map((side) => side.id), OTHER_SIDE];
    const pilots = partyPilots(entry.unit.kills, analysis.assignment);
    const listed = ids.flatMap((id) => {
      const stats = analysis.stats.get(id);
      if (!stats) return [];
      const parties =
        id === OTHER_SIDE
          ? analysis.other
          : (analysis.sides.find((side) => side.id === id)?.parties ?? []);
      const factionID = analysis.sides.find((side) => side.id === id)?.factionID;
      const shown = parties.slice(0, MAX_PARTIES).map(partyName).join(', ');
      return [
        {
          id,
          label:
            id === OTHER_SIDE
              ? i18n.t('br.detail.other')
              : teamName({ parties, factionID }, pilots, partyName, i18n),
          parties:
            parties.length > MAX_PARTIES ? `${shown} +${parties.length - MAX_PARTIES}` : shown,
          partyKeys: parties,
          stats,
          ships: [...stats.ships.entries()]
            .map(([typeID, usage]) => ({ typeID, ...usage }))
            .sort((a, b) => b.flown + b.lost - (a.flown + a.lost) || a.typeID - b.typeID)
            .slice(0, 8),
        },
      ];
    });
    return listed.sort((a, b) =>
      compareTeams({ id: a.id, pilots: a.stats.pilots }, { id: b.id, pilots: b.stats.pilots }),
    );
  });
  return { NEW_SIDE, moveParty, resetSides, linkText, rows };
}
