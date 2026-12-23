import type { EsiFitting } from '@/core/esi/fittings';
import type { EsiFitLink, useFitBase } from '@/modules/fitting/ui/useFitBase';
import type { useFitImport } from '@/modules/fitting/ui/useFitImport';
import type { useFitTabs } from '@/modules/fitting/ui/useFitTabs';

export type FitCharacterDeps = Pick<
  ReturnType<typeof useFitBase>,
  'tabs' | 'activeTabId' | 'fitName' | 'flash' | 'i18n'
> &
  Pick<ReturnType<typeof useFitTabs>, 'activateTab' | 'persistTabs'> &
  Pick<ReturnType<typeof useFitImport>, 'openCharacterFitting'>;

/** 标签页和角色的游戏内装配之间的对应关系 */
export function useFitCharacter(deps: FitCharacterDeps) {
  const { tabs, activeTabId, fitName, flash, i18n, activateTab, persistTabs, openCharacterFitting } =
    deps;

  const linkedTo = (characterId: number, fittingId: number) =>
    tabs.value.filter(
      (tab) => tab.esi?.characterId === characterId && tab.esi.fittingId === fittingId,
    );

  /** 已经打开的切到那个标签页（保留没保存的改动），否则导入；标签页开满时返回 false */
  const openEsi = async (fitting: EsiFitting, characterId: number): Promise<boolean> => {
    const [existing] = linkedTo(characterId, fitting.fitting_id);
    if (existing) {
      activateTab(existing.id);
      return true;
    }
    return openCharacterFitting(fitting, characterId);
  };

  const unlink = (characterId: number, fittingId: number) => {
    for (const tab of linkedTo(characterId, fittingId)) {
      tab.esi = undefined;
    }
  };

  /** 保存期间可能换了标签页，所以按发起保存的那个标签页记录 */
  const onEsiSaved = (tabId: string | undefined, link: EsiFitLink) => {
    const tab = tabs.value.find((entry) => entry.id === tabId);
    if (!tab) {
      return;
    }
    tab.esi = link;
    tab.name = link.name;
    if (tab.id === activeTabId.value) {
      fitName.value = link.name;
    }
    persistTabs();
  };

  const onEsiRemoved = (characterId: number, fitting: EsiFitting) => {
    unlink(characterId, fitting.fitting_id);
    persistTabs();
    flash(i18n.t('fitting.character.removed', { name: fitting.name }));
  };

  return { openEsi, onEsiSaved, onEsiRemoved };
}
