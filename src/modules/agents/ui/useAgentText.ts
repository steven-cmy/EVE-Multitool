import { useI18n } from 'vue-i18n';
import { pickLocale } from '@/core/sde/locale';
import { npcEntityName } from '@/core/sde/npcNames';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import type { AgentAccess } from '@/shared/standing/agentAccess';
import type { AgentKind, AgentMark, AgentSite } from '../domain/data';

/** 发 Paragon 任务的 NPC 军团，种类名就用它的官方名称 */
const PARAGON = 1000419;

/** 种类、图标、信标和声望在页面上怎么写 */
export function useAgentText() {
  const { t, locale } = useI18n();
  const language = useLanguageStore();

  const kindName = (kind: AgentKind): string =>
    kind === 'paragon'
      ? (npcEntityName(PARAGON, language.getNameLang()) ?? 'Paragon')
      : t(`agents.kind.${kind}`);
  /** 普通和统合部的没有说明 */
  const kindHint = (kind: AgentKind): string | undefined => {
    if (kind === 'basic' || kind === 'concord') return undefined;
    return t(`agents.hint.${kind === 'event' || kind === 'tutorial' ? 'old' : kind}`);
  };
  const markName = (mark: AgentMark): string =>
    mark === 'locator' ? t('agents.locator') : kindName(mark);
  const markTitle = (mark: AgentMark): string =>
    `${markName(mark)}\n${mark === 'locator' ? t('agents.hint.locator') : kindHint(mark)}`;

  const siteName = (site: AgentSite): string =>
    pickLocale(site.name, language.getNameLang()) || t('agents.space.unknown');

  const accessText = ({ open, gap }: AgentAccess): string => {
    if (open) return t('agents.access.open');
    if (gap === undefined) return t('agents.access.hostile');
    // 往上取，不把差一点点写成差 0.00
    const value = new Intl.NumberFormat(locale.value, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(Math.ceil(gap * 100 - 1e-6) / 100);
    return t('agents.access.gap', { value });
  };

  return { kindName, kindHint, markName, markTitle, siteName, accessText };
}
