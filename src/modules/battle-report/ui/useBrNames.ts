import { npcEntityName } from '@/core/sde/npcNames';
import { loadFittingIndexRows } from '@/core/sde/fittingIndex';
import { NPC_PARTY, partyIdOf } from '@/modules/battle-report/domain/sides';
import { buildShipTech } from '@/modules/battle-report/domain/shipTech';
import { systemRowName } from '@/core/industry';
import { useBrBase } from '@/modules/battle-report/ui/useBrBase';

export type BrNamesDeps = Pick<
  ReturnType<typeof useBrBase>,
  'shipTech' | 'systemRows' | 'lang' | 'shipNames' | 'entityNames'
>;

export function useBrNames(deps: BrNamesDeps) {
  const { shipTech, systemRows, lang, shipNames, entityNames } = deps;
  void loadFittingIndexRows()
    .then((rows) => {
      shipTech.value = buildShipTech(rows);
    })
    .catch(() => undefined);
  const techOf = (typeID: number) => shipTech.value.byType.get(typeID);

  const systemName = (id: number | undefined): string => {
    const row = id ? systemRows.value.get(id) : undefined;
    return row ? systemRowName(row, lang.value) : String(id ?? '');
  };
  const shipName = (id: number): string => shipNames.value.get(id) ?? String(id);
  const partyName = (key: string): string => {
    if (key === NPC_PARTY) return 'NPC';
    const id = partyIdOf(key);
    return npcEntityName(id, lang.value) ?? entityNames.value.get(id) ?? String(id);
  };
  return { techOf, systemName, shipName, partyName };
}
