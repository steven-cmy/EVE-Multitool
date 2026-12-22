// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { multibuyText, parseImport, sendToAppraisal } from '../quickbarExport';

const names: Record<string, number> = { tritanium: 34, pyerite: 35, rifter: 587, 'damage control ii': 2048 };
const byId = new Map(Object.entries(names).map(([name, id]) => [id, name]));

vi.mock('@/core/sde', async (original) => ({
  ...(await original<typeof import('@/core/sde')>()),
  findTypeByExactName: async (name: string) => names[name.toLowerCase()],
  getType: async (id: number) => {
    const name = byId.get(id);
    return name ? { typeID: id, name: { en: name[0]!.toUpperCase() + name.slice(1) }, published: true } : undefined;
  },
}));

const emitted = vi.hoisted(() => [] as unknown[]);
vi.mock('@/core/events/bus', () => ({ emit: (name: string, payload: unknown) => emitted.push([name, payload]) }));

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

  it('导入：复用估价页的解析，保留个数，同一物品合并，认不出的单独返回', async () => {
    const { entries, unrecognized } = await parseImport('Tritanium 1000\nTritanium x20\nPyerite 5\nNo Such Thing 3');
    expect(entries).toEqual([
      { typeId: 34, qty: 1020 },
      { typeId: 35, qty: 5 },
    ]);
    expect(unrecognized.length).toBe(1);
  });
});
