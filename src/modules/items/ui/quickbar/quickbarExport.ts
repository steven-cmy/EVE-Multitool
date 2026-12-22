import { emit } from '@/core/events/bus';
import { getSearchRowMap, searchRowName } from '@/core/sde';
import { copyText } from '@/shared/copyText';
import { parseItemList } from '@/shared/itemListParser';
import type { QuickbarEntry } from '@/modules/items/store/QuickbarStore';

/** 一次取全部英文名（游戏的 Multibuy 认英文名）；取不到的物品跳过 */
const englishNames = async (entries: QuickbarEntry[]): Promise<{ typeId: number; qty: number; name: string }[]> => {
  const rows = await getSearchRowMap().catch(() => undefined);
  if (!rows) return [];
  return entries.flatMap((entry) => {
    const row = rows.get(entry.typeId);
    return row ? [{ ...entry, name: searchRowName(row, 'en') }] : [];
  });
};

/** Multibuy 可粘贴的文本：每行「英文名 个数」 */
export async function multibuyText(entries: QuickbarEntry[]): Promise<string> {
  return (await englishNames(entries)).map((item) => `${item.name} ${item.qty}`).join('\n');
}

/** 一键拷贝到游戏里的 Multibuy 窗口可粘贴的格式（带个数） */
export async function copyMultibuy(entries: QuickbarEntry[]): Promise<boolean> {
  if (entries.length === 0) return false;
  const text = await multibuyText(entries);
  if (!text) return false;
  return copyText(text);
}

/** 送去估价页（估价模块处理这个事件，没装它就什么也不发生） */
export async function sendToAppraisal(entries: QuickbarEntry[]): Promise<void> {
  const items = (await englishNames(entries)).map((item) => ({
    typeID: item.typeId,
    name: item.name,
    quantity: item.qty,
  }));
  emit('items:appraise', { items });
}

/**
 * 导入文本：用估价页登记的多格式解析（物品清单、资产列表、EFT / 配装、合同、击杀报告等），
 * 同一物品合并个数；认不出的行单独返回。
 */
export async function parseImport(text: string): Promise<{ entries: QuickbarEntry[]; unrecognized: string[] }> {
  const { entries, unrecognized } = await parseItemList(text);
  const merged = new Map<number, number>();
  for (const entry of entries) merged.set(entry.typeId, (merged.get(entry.typeId) ?? 0) + entry.qty);
  return {
    entries: [...merged].map(([typeId, qty]) => ({ typeId, qty: Math.max(1, Math.floor(qty)) })),
    unrecognized,
  };
}
