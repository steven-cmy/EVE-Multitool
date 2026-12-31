import { openOutbound } from '@/shared/link/outbound';
import { npcEntityName } from '@/core/sde/npcNames';
import { partyIdOf } from '@/modules/battle-report/domain/sides';
import { ref, watch, computed } from 'vue';
import { buildComposition } from '@/modules/battle-report/domain/composition';
import { battleOfKills, computePilots } from '@/modules/battle-report/domain/pilots';
import type { SideDamage } from '@/modules/battle-report/domain/pilots';
import { zkillKillUrl, zkillShipUrl } from '@/modules/battle-report/domain/killList';
import { sideColor } from '@/modules/battle-report/domain/colors';
import { editsToQuery } from '@/modules/battle-report/domain/battleEdits';
import { useBrBase } from '@/modules/battle-report/ui/useBrBase';
import { useBrSides } from '@/modules/battle-report/ui/useBrSides';
import { useBrUnits } from '@/modules/battle-report/ui/useBrUnits';
import { useBrNames } from '@/modules/battle-report/ui/useBrNames';
import { keepOnBack } from '@/shared/back/pageMemory';

export type BrDetailDeps = Pick<
  ReturnType<typeof useBrBase>,
  | 'route'
  | 'router'
  | 'battleEdits'
  | 'shareCode'
  | 'shipGroups'
  | 'i18n'
  | 'shipVolumes'
  | 'shipTech'
  | 'entityNames'
  | 'lang'
> &
  Pick<ReturnType<typeof useBrSides>, 'rows'> &
  Pick<ReturnType<typeof useBrUnits>, 'current'> &
  Pick<ReturnType<typeof useBrNames>, 'partyName'>;

export function useBrDetail(deps: BrDetailDeps) {
  const {
    route,
    router,
    battleEdits,
    shareCode,
    shipGroups,
    i18n,
    shipVolumes,
    shipTech,
    entityNames,
    lang,
    rows,
    current,
    partyName,
  } = deps;
  const detailTab = ref('involved');
  /** 「参战」和「伤害」两个标签页共用：按飞行员还是按船体统计；也写进链接，默认飞行员 */
  const listMode = ref<'pilot' | 'ship'>('pilot');
  const withListMode = (query: Record<string, string>): Record<string, string> => ({
    ...query,
    ...(listMode.value === 'ship' ? { view: 'ship' } : {}),
    ...(shareCode.value ? { share: shareCode.value } : {}),
    ...editsToQuery(battleEdits.value),
  });
  watch([listMode, battleEdits], () => {
    const rest = Object.fromEntries(
      Object.entries(route.query as Record<string, string>).filter(
        ([key]) => key !== 'view' && key !== 'bm' && key !== 'bs',
      ),
    );
    router.replace({ query: withListMode(rest) }).catch(() => undefined);
  });
  /** 展开了多船体明细的飞行员：拨 ID:角色 ID */
  const openShips = ref(new Set<string>());
  keepOnBack('br.tab', detailTab);
  keepOnBack('br.openShips', openShips);
  const shipsKey = (sideId: string, characterID: number) => `${sideId}:${characterID}`;
  const isShipsOpen = (sideId: string, characterID: number) =>
    openShips.value.has(shipsKey(sideId, characterID));
  const toggleShips = (sideId: string, characterID: number) => {
    const next = new Set(openShips.value);
    const key = shipsKey(sideId, characterID);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    openShips.value = next;
  };
  const composition = computed(
    () =>
      new Map(
        rows.value.map((row) => [
          row.id,
          buildComposition(
            pilotData.value.get(row.id)?.ships ?? [],
            shipGroups.value,
            i18n.t('br.composition.unknown'),
            shipVolumes.value,
            shipTech.value,
          ),
        ]),
      ),
  );
  const pilotData = computed(() =>
    current.value
      ? computePilots(
          current.value.unit.kills,
          current.value.analysis.assignment,
          battleOfKills(current.value.unit),
        )
      : new Map<string, SideDamage>(),
  );
  const durationMinutes = computed(() => {
    const unit = current.value?.unit;
    return unit
      ? Math.max(1, Math.round((Date.parse(unit.endedAt) - Date.parse(unit.startedAt)) / 60000))
      : 0;
  });
  const totalPilots = computed(() => rows.value.reduce((sum, row) => sum + row.stats.pilots, 0));
  const partyCategory = (key: string) =>
    key.startsWith('a:') ? 'alliances' : key.startsWith('p:') ? 'characters' : 'corporations';
  const partyId = (key: string) => partyIdOf(key);
  /** 死过的船链到那条击杀，没死过的链到 zKill 的船型页 */
  const lossUrl = (killmailID: number | undefined, shipTypeID?: number): string | undefined =>
    killmailID ? zkillKillUrl(killmailID) : shipTypeID ? zkillShipUrl(shipTypeID) : undefined;
  /** 联盟下面实际出现的军团 ID */
  const groupCorpIds = (sideId: string, party: string): number[] => {
    const ids = new Set<number>();
    for (const pilot of pilotData.value.get(sideId)?.pilots ?? []) {
      if (pilot.party === party && pilot.corporationID) ids.add(pilot.corporationID);
    }
    return [...ids];
  };
  const characterName = (id: number): string => entityNames.value.get(id) ?? String(id);
  const nameOf = (id: number | undefined): string | undefined =>
    id
      ? (npcEntityName(id, lang.value) ?? entityNames.value.get(id) ?? String(id))
      : undefined;
  /** 飞行员所属的联盟与军团名：联盟在前；没有联盟就只写军团 */
  const orgText = (pilot: { corporationID?: number; allianceID?: number }): string =>
    [nameOf(pilot.allianceID), nameOf(pilot.corporationID)].filter(Boolean).join(' · ');
  /** 一个参与方写成"联盟名 · 军团名"：联盟在前；没有联盟时军团名占联盟的位置，只写一个名字 */
  const groupParts = (sideId: string, party: string): { main: string; sub: string } => {
    if (!party.startsWith('a:')) return { main: partyName(party), sub: '' };
    return { main: partyName(party), sub: groupCorps(sideId, party) };
  };
  /** 联盟下面实际出现的军团名 */
  const groupCorps = (sideId: string, party: string): string => {
    const ids = new Set<number>();
    for (const pilot of pilotData.value.get(sideId)?.pilots ?? []) {
      if (pilot.party === party && pilot.corporationID) ids.add(pilot.corporationID);
    }
    return [...ids].map((id) => nameOf(id)).join(', ');
  };
  const shareOf = (value: number, total: number | undefined): number =>
    total && total > 0 ? value / total : 0;
  const formatDamage = (value: number): string =>
    value >= 1_000_000
      ? `${(value / 1_000_000).toFixed(2)}M`
      : value >= 1000
        ? `${(value / 1000).toFixed(1)}k`
        : String(Math.round(value));
  const colorOfSide = sideColor;
  return {
    detailTab,
    listMode,
    withListMode,
    isShipsOpen,
    toggleShips,
    composition,
    pilotData,
    durationMinutes,
    totalPilots,
    partyCategory,
    partyId,
    lossUrl,
    openUrl: openOutbound,
    groupCorpIds,
    characterName,
    nameOf,
    orgText,
    groupParts,
    shareOf,
    formatDamage,
    colorOfSide,
  };
}
