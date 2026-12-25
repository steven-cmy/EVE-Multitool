import { describe, expect, it } from 'vitest';
import zh from '../../i18n/zh-CN.json';
import { COLORINGS } from '../coloring';
import { MODE_GROUPS, modeOf, MODES } from '../modes';

const items = MODE_GROUPS.flatMap((group) => MODES[group]);

describe('筛选栏', () => {
  it('每种着色的每个取值正好有一项', () => {
    const all = COLORINGS.flatMap(({ id, variants }) => variants?.map((v) => `${id}:${v}`) ?? [id]);
    const listed = items.filter((row) => row.coloring).map((row) => row.id);
    expect([...listed].sort()).toEqual([...all].sort());
  });

  it('每一项和每一组都有名称', () => {
    const text = (key: string) =>
      key.split('.').reduce<unknown>((at, part) => (at as Record<string, unknown>)?.[part], zh);
    const keys = [...items.map((row) => row.label), ...MODE_GROUPS.map((id) => `map.modes.${id}`)];
    expect(keys.filter((key) => typeof text(key) !== 'string')).toEqual([]);
  });

  it('按着色和取值找到那一项；不认识的归到安全等级', () => {
    expect(modeOf('sovDevelopment', 'military')).toMatchObject({
      group: 'sovereignty',
      item: { id: 'sovDevelopment:military' },
    });
    expect(modeOf('?', '').item.id).toBe('security');
  });
});
