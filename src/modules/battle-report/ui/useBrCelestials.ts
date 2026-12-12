import { ref } from 'vue';
import { resolveCelestialNames } from '@/core/esi/celestials';

export function useBrCelestials() {
  /** zKill 标出的最近天体/空间站的名称；按星系懒加载，取不到的不显示 */
  const celestialNames = ref(new Map<number, string>());
  const nearName = (id: number | undefined): string | undefined =>
    id ? celestialNames.value.get(id) : undefined;
  const loadCelestials = async (rows: { systems: number[]; locationID?: number }[]) => {
    const bySystem = new Map<number, number[]>();
    for (const row of rows) {
      const system = row.systems[0];
      if (system === undefined || !row.locationID || celestialNames.value.has(row.locationID))
        continue;
      bySystem.set(system, [...(bySystem.get(system) ?? []), row.locationID]);
    }
    for (const [system, ids] of bySystem) {
      const found = await resolveCelestialNames(system, ids);
      if (found.size) celestialNames.value = new Map([...celestialNames.value, ...found]);
    }
  };
  return { nearName, loadCelestials };
}
