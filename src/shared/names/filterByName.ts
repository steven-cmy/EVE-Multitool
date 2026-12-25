import type { SelectOption } from 'naive-ui';
import i18n from '@/core/i18n';
import { findOfficialNames } from '@/core/sde/officialNames';

/** 可搜索下拉框的 `filter`：选项里的官方名称显示英文时，输入原文也能找到 */
export function filterByName(pattern: string, option: SelectOption): boolean {
  const query = pattern.trim().toLowerCase();
  const label = String(option.label ?? option.value ?? '');
  if (label.toLowerCase().includes(query)) return true;
  const lang = i18n.global.locale.value.split('-')[0]!;
  return findOfficialNames(label, lang).some(({ originals }) =>
    originals.some((name) => name.toLowerCase().includes(query)),
  );
}
