/**
 * 有势力归属的负安等星系：NPC 0.0 和 Pochven（public/sde/npc-null-systems.json，由 `npm run sde:index` 生成）。
 * 只下载一次；失败不缓存，下次再试。
 */
let systems: Promise<ReadonlySet<number>> | null = null;

export const loadNpcNullSystems = (): Promise<ReadonlySet<number>> => {
  if (!systems) {
    const url = `${import.meta.env.BASE_URL}sde/npc-null-systems.json`;
    systems = fetch(url)
      .then((response) => {
        if (!response.ok) {
          throw new Error('SDE NPC null-sec list missing, run npm run sde:index');
        }
        return response.json() as Promise<{ systems: number[] }>;
      })
      .then((file) => new Set(file.systems))
      .catch((error) => {
        systems = null;
        throw error;
      });
  }
  return systems;
};
