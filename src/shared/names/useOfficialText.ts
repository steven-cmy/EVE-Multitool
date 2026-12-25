import { useI18n } from 'vue-i18n';
import { DEFAULT_LOCALE } from '@/core/i18n';
import { noteOfficialName } from '@/core/sde/officialNames';
import { useLanguageStore } from '@/core/settings/LanguageStore';

/**
 * 写在界面文案里的官方名称（势力、技能等，不是从 SDE 取的）：
 * “重要名称”设为英文时取英文文案，并记下原文供悬停显示。普通界面文字仍用 `t`。
 */
export function useOfficialText(): (key: string) => string {
  const { t } = useI18n();
  const language = useLanguageStore();
  return (key) => {
    const own = t(key);
    const lang = language.getShortLocale() ?? 'en';
    if (lang === 'en' || language.getNameLang() !== 'en') return own;
    const english = t(key, {}, { locale: DEFAULT_LOCALE });
    noteOfficialName({ en: english, [lang]: own });
    return english;
  };
}
