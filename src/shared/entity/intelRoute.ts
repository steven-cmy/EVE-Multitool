export type IntelKind = 'character' | 'corporation' | 'alliance';

/** 角色、军团、联盟在情报工具里的页面 */
export const intelRoute = (kind: IntelKind, id: number) => ({
  name: kind === 'character' ? 'intel' : `intel-${kind}`,
  params: { id },
});
