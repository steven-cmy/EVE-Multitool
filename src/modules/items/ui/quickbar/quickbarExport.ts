import { emit } from '@/core/events/bus';
import { findTypeByExactName, getType, pickLocale } from '@/core/sde';
import { parseLines, resolveLines } from '@/modules/appraisal';
import type { QuickbarEntry } from '@/modules/items/store/QuickbarStore';

/** 游戏里的 Multibuy 认英文名；每行「名称 个数」 */
export async function multibuyText(entries: QuickbarEntry[]): Promise<string> {
  const lines = await Promise.all(
    entries.map(async (entry) => {
      const type = await getType(entry.typeId).catch(() => undefined);
      return type ? `${pickLocale(type.name, 'en')} ${entry.qty}` : undefined;
    }),
  );
  return lines.filter((line): line is string => line !== undefined).join('\n');
}

/** 一键拷贝到游戏里的 Multibuy 窗口可粘贴的格式（带个数） */
export async function copyMultibuy(entries: QuickbarEntry[]): Promise<boolean> {
  if (entries.length === 0) return false;
  const text = await multibuyText(entries);
  if (!text) return false;
  await navigator.clipboard.writeText(text);
  return true;
}

/** 送去估价页（估价模块处理这个事件，没装它就什么也不发生） */
export async function sendToAppraisal(entries: QuickbarEntry[]): Promise<void> {
  const items = await Promise.all(
    entries.map(async (entry) => {
      const type = await getType(entry.typeId).catch(() => undefined);
      return type
        ? { typeID: entry.typeId, name: pickLocale(type.name, 'en'), quantity: entry.qty }
        : undefined;
    }),
  );
  emit('items:appraise', { items: items.filter((item): item is NonNullable<typeof item> => item !== undefined) });
}

/**
 * 导入文本：复用估价页的解析器（物品清单、资产列表、EFT / 配装、合同、击杀报告等），
 * 同一物品合并个数；认不出的行单独返回。
 */
export async function parseImport(
  text: string,
): Promise<{ entries: QuickbarEntry[]; unrecognized: string[] }> {
  const { items, unrecognized } = await resolveLines(parseLines(text).lines, findTypeByExactName, getType);
  const merged = new Map<number, number>();
  for (const item of items) merged.set(item.typeID, (merged.get(item.typeID) ?? 0) + item.quantity);
  return {
    entries: [...merged].map(([typeId, qty]) => ({ typeId, qty: Math.max(1, Math.floor(qty)) })),
    unrecognized,
  };
}
