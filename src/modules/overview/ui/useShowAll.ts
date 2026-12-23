import type { Ref } from 'vue';
import { setShowAllBrackets } from '@/modules/overview/domain/edit';
import { BRACKET_SHOW_ALL, type OverviewProfile } from '@/modules/overview/domain/profile';
import type { Edit } from './useEditor';

/** “显示所有 bracket”开关：记住打开前用的 bracket 预设，关掉时换回去 */
export function useShowAll(profile: Ref<OverviewProfile | undefined>, edit: Edit) {
  const previous = new Map<string, string>();
  return (index: number, on: boolean) => {
    const tab = profile.value?.tabs[index];
    if (!tab) return;
    if (on && tab.bracket && tab.bracket !== BRACKET_SHOW_ALL) previous.set(tab.name, tab.bracket);
    edit((draft) => setShowAllBrackets(draft, draft.tabs[index]!, on, previous.get(tab.name)));
  };
}

export type ShowAll = ReturnType<typeof useShowAll>;
