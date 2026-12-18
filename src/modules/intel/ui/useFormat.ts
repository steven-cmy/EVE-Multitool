import { useI18n } from 'vue-i18n';

export function useFormat() {
  const { locale } = useI18n();
  const number = (value: number, digits = 0) =>
    new Intl.NumberFormat(locale.value, { maximumFractionDigits: digits }).format(value);
  const isk = (value: number) =>
    new Intl.NumberFormat(locale.value, { notation: 'compact', maximumFractionDigits: 1 }).format(
      value,
    );
  const percent = (share: number) =>
    new Intl.NumberFormat(locale.value, { style: 'percent', maximumFractionDigits: 0 }).format(
      share,
    );
  const date = (value: string | number) => new Date(value).toISOString().slice(0, 10);
  return { number, isk, percent, date };
}
