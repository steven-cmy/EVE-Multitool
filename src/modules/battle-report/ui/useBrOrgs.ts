import { ref, computed, watch, onBeforeUnmount } from 'vue';
import { backendNameSearch } from '@/core/backend/esiProvider';
import { useBrBase } from '@/modules/battle-report/ui/useBrBase';

export type BrOrgsDeps = Pick<
  ReturnType<typeof useBrBase>,
  'result' | 'entityNames' | 'partyText' | 'opponentText'
>;

export function useBrOrgs(deps: BrOrgsDeps) {
  const { result, entityNames, partyText, opponentText } = deps;
  /**
   * 联盟/军团名称的自动完成。ESI 现在没有公开的名称搜索（只有要登录授权的角色搜索），
   * zKillboard 也没有公开的搜索接口，所以候选来自三处：这个浏览器里查过的、当前战报里出现过的，
   * 和后端在击杀里见过的联盟/军团（前缀匹配，后端不可用时没有这一项）。
   */
  const RECENT_KEY = 'br.recentOrgs';
  const loadRecent = (): string[] => {
    try {
      const value = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]');
      return Array.isArray(value) ? value.filter((name) => typeof name === 'string') : [];
    } catch {
      return [];
    }
  };
  const recentOrgs = ref<string[]>(loadRecent());
  const rememberOrg = (name: string) => {
    recentOrgs.value = [name, ...recentOrgs.value.filter((value) => value !== name)].slice(0, 30);
    try {
      localStorage.setItem(RECENT_KEY, JSON.stringify(recentOrgs.value));
    } catch {
      // 存不下就只在本次页面里记着
    }
  };
  const seenOrgNames = computed<string[]>(() => {
    const names = new Set<string>();
    for (const kill of result.value?.kills ?? []) {
      for (const who of [kill.victim, ...kill.attackers]) {
        for (const id of [who.allianceID, who.corporationID]) {
          const name = id ? entityNames.value.get(id) : undefined;
          if (name) names.add(name);
        }
      }
    }
    return [...names].sort((a, b) => a.localeCompare(b));
  });
  /** 后端按前缀给的候选（击杀里见过的联盟和军团），按输入防抖后取；后端不可用时没有 */
  const remoteOrgs = ref(new Map<string, string[]>());
  const REMOTE_DEBOUNCE_MS = 300;
  const remoteTimers = new Map<string, ReturnType<typeof setTimeout>>();
  const queryRemoteOrgs = (text: string) => {
    const key = text.trim().toLowerCase();
    if ([...key].length < 2 || remoteOrgs.value.has(key)) return;
    clearTimeout(remoteTimers.get(key));
    remoteTimers.set(
      key,
      setTimeout(async () => {
        remoteTimers.delete(key);
        const names = await backendNameSearch(key, ['alliance', 'corporation']);
        remoteOrgs.value = new Map(remoteOrgs.value).set(key, names);
      }, REMOTE_DEBOUNCE_MS),
    );
  };
  watch([partyText, opponentText], ([party, opponent]) => {
    queryRemoteOrgs(party);
    queryRemoteOrgs(opponent);
  });
  onBeforeUnmount(() => {
    for (const timer of remoteTimers.values()) clearTimeout(timer);
  });
  const orgOptions = (text: string) => {
    const query = text.trim().toLowerCase();
    const all = [
      ...new Set([
        ...recentOrgs.value,
        ...seenOrgNames.value,
        ...(remoteOrgs.value.get(query) ?? []),
      ]),
    ];
    return all
      .filter((name) => !query || name.toLowerCase().includes(query))
      .filter((name) => name.toLowerCase() !== query)
      .slice(0, 12)
      .map((name) => ({ label: name, value: name }));
  };
  return { rememberOrg, orgOptions };
}
