import { defineStore } from 'pinia';
import { useI18n } from 'vue-i18n';
import { englishNames } from '@/core/settings/englishNames';
import { loadSettings, patchSettings } from '@/core/settings/settings';
import { ensureLocale, languageNames, supportedLocales } from '@/core/i18n';
import {
  enUS,
  zhCN,
  deDE,
  esES,
  frFR,
  jaJP,
  koKR,
  ruRU,
  dateEnUS,
  dateZhCN,
  dateDeDE,
  dateEsES,
  dateFrFR,
  dateJaJP,
  dateKoKR,
  dateRuRU,
  type NLocale,
  type NDateLocale,
} from 'naive-ui';

const uiLocaleMap: Record<string, UILocale> = {
  enUS: { locale: enUS, dateLocale: dateEnUS },
  zhCN: { locale: zhCN, dateLocale: dateZhCN },
  deDE: { locale: deDE, dateLocale: dateDeDE },
  esES: { locale: esES, dateLocale: dateEsES },
  frFR: { locale: frFR, dateLocale: dateFrFR },
  jaJP: { locale: jaJP, dateLocale: dateJaJP },
  koKR: { locale: koKR, dateLocale: dateKoKR },
  ruRU: { locale: ruRU, dateLocale: dateRuRU },
};

type UILocale = {
  locale: NLocale;
  dateLocale: NDateLocale;
};

export const useLanguageStore = defineStore('LanguageStore', () => {
  const i18n = useI18n();
  englishNames.value = loadSettings().englishNames;

  async function setLocale(newLocale: string) {
    if (newLocale !== i18n.locale.value) {
      // 先把这种语言的文案下载好再切换，否则界面会闪一下 key
      await ensureLocale(newLocale);
      patchSettings({ locale: newLocale });
      i18n.locale.value = newLocale;
    }
    const h = document.querySelector('html');
    h?.setAttribute('lang', newLocale);
  }

  function setEnglishNames(value: boolean) {
    englishNames.value = value;
    patchSettings({ englishNames: value });
  }

  const short = (locale: string) => locale.split('-')[0];
  const dense = (locale: string) => locale.replace(/\-/g, '');

  const getLocale = () => i18n.locale.value;
  const getShortLocale = () => short(i18n.locale.value);
  /** 官方名称（物品、星系等）用的语言：“重要名称”设为英文时是 en，否则和界面语言一致 */
  const getNameLang = (): string => (englishNames.value ? 'en' : (getShortLocale() ?? 'en'));
  const getDenseLocale = () => dense(i18n.locale.value);

  const availableLocales = () =>
    supportedLocales.map((loc) => ({ value: loc, label: languageNames[loc] ?? loc }));

  const getLocaleCodes = () => {
    return supportedLocales.map((loc) => dense(loc));
  };

  const getUILocales = () => {
    const locales: Record<string, UILocale> = {};
    supportedLocales.forEach((loc) => {
      const key = dense(loc);
      locales[loc] = (uiLocaleMap[key] ?? uiLocaleMap['enUS']) as UILocale;
    });
    return locales;
  };

  return {
    getLocale,
    getShortLocale,
    getNameLang,
    englishNames,
    setEnglishNames,
    getDenseLocale,
    setLocale,
    availableLocales,
    getLocaleCodes,
    getUILocales,
    short,
    dense,
  };
});
