import { defineStore } from 'pinia';
import { useI18n } from 'vue-i18n';
import { patchSettings } from '@/settings/settings';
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

  function setLocale(newLocale: string) {
    if (newLocale !== i18n.locale.value) {
      patchSettings({ locale: newLocale });
      i18n.locale.value = newLocale;
    }
    const h = document.querySelector('html');
    h?.setAttribute('lang', newLocale);
  }

  const short = (locale: string) => locale.split('-')[0];
  const dense = (locale: string) => locale.replace(/\-/g, '');

  const getLocale = () => i18n.locale.value;
  const getShortLocale = () => short(i18n.locale.value);
  const getDenseLocale = () => dense(i18n.locale.value);
  // const getDateLocale = (loc: string = getDenseLocale()) =>
  //   `date${loc.charAt(0).toUpperCase() + loc.slice(1)}`;

  const availableLocales = () => {
    const { availableLocales } = i18n;
    return availableLocales.map((loc) => ({
      value: loc,
      label: (i18n.messages.value[loc]?.languageName || loc) as string,
    }));
  };

  const getLocaleCodes = () => {
    const { availableLocales } = i18n;
    return availableLocales.map((loc) => dense(loc));
  };

  const getUILocales = () => {
    const { availableLocales } = i18n;
    const locales: Record<string, UILocale> = {};
    availableLocales.forEach((loc) => {
      const key = dense(loc);
      locales[loc] = (uiLocaleMap[key] ?? uiLocaleMap['enUS']) as UILocale;
    });
    return locales;
  };

  return {
    getLocale,
    getShortLocale,
    getDenseLocale,
    setLocale,
    availableLocales,
    getLocaleCodes,
    getUILocales,
    short,
    dense,
  };
});
