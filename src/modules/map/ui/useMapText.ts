import { useI18n } from 'vue-i18n';
import { useOfficialText } from '@/shared/names/useOfficialText';

const FACTION = /^map\.fw\.(caldari|minmatar|amarr|gallente)$/;

/** 图例、模式名的文字：四大势力是官方名称，其余是界面文字 */
export function useMapText(): (key: string) => string {
  const { t } = useI18n();
  const officialText = useOfficialText();
  return (key) => (FACTION.test(key) ? officialText(key) : t(key));
}
