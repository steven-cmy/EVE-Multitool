// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { parseLines, resolveLines } from '@/modules/appraisal';
import { registerItemListParser } from '@/shared/itemListParser';
import { multibuyText, parseImport, sendToAppraisal } from '../quickbarExport';

const names: Record<string, number> = { tritanium: 34, pyerite: 35, rifter: 587, 'damage control ii': 2048 };
const rows = new Map(
  Object.entries(names).map(([name, id]) => [id, [id, name[0]!.toUpperCase() + name.slice(1), '', 0, 0, {}]]),
);
const byName = async (name: string) => names[name.toLowerCase()];

vi.mock('@/core/sde', async (original) => ({
  ...(await original<typeof import('@/core/sde')>()),
  getSearchRowMap: async () => rows,
  getType: async (id: number) => (rows.has(id) ? { typeID: id, published: true } : undefined),
}));

const emitted = vi.hoisted(() => [] as unknown[]);
vi.mock('@/core/events/bus', () => ({ emit: (name: string, payload: unknown) => emitted.push([name, payload]) }));

beforeEach(() => {
  emitted.length = 0;
  // 估价模块启动时登记的解析器：这里用同一套真实的解析和匹配
  registerItemListParser(async (text) => {
    const { items, unrecognized } = await resolveLines(parseLines(text).lines, byName);
    return { entries: items.map((item) => ({ typeId: item.typeID, qty: item.quantity })), unrecognized };
  });
});

describe('快捷栏导出与导入', () => {
  it('Multibuy 文本：英文名加个数，每行一个', async () => {
    expect(
      await multibuyText([
        { typeId: 34, qty: 1000 },
        { typeId: 35, qty: 3 },
      ]),
    ).toBe('Tritanium 1000\nPyerite 3');
  });

  it('送估价：发出带 typeID 和个数的事件', async () => {
    await sendToAppraisal([{ typeId: 34, qty: 7 }]);
    expect(emitted).toEqual([['items:appraise', { items: [{ typeID: 34, name: 'Tritanium', quantity: 7 }] }]]);
  });

  it('导入：用估价页的解析，保留个数，同一物品合并，认不出的单独返回', async () => {
    const { entries, unrecognized } = await parseImport('Tritanium 1000\nTritanium x20\nPyerite 5\nNo Such Thing 3');
    expect(entries).toEqual([
      { typeId: 34, qty: 1020 },
      { typeId: 35, qty: 5 },
    ]);
    expect(unrecognized.length).toBe(1);
  });
});
