import { expect, it } from 'vitest';
import { filterQuery, filterRows, parseFilter, sortByName } from '../filter';
import { list } from './fixture';

const ids = (query: Record<string, string>, rows: 'sites' | 'missions' = 'sites', lang = 'zh') => {
  const filter = parseFilter(query);
  const { sites, missions } = list();
  const found: { id: number }[] =
    rows === 'sites' ? filterRows(sites, filter, lang) : filterRows(missions, filter, lang);
  return found.map(({ id }) => id);
};

it('网址里的条件来回转换不变，乱写的不要', () => {
  const filter = { q: 'a b', kind: 24, faction: 500010, levels: [2, 4] };
  expect(filterQuery(filter)).toEqual({ q: 'a b', kind: 24, faction: 500010, level: '2,4' });
  expect(parseFilter({ q: 'a b', kind: '24', faction: '500010', level: '4,2,9' })).toEqual(filter);
  expect(parseFilter({ kind: 'x', faction: '-1', level: 'all' })).toEqual({
    q: '',
    kind: undefined,
    faction: undefined,
    levels: [],
  });
  expect(filterQuery(parseFilter({}))).toEqual({});
});

it('界面语言的名称和英文名都能搜，几个词都要有', () => {
  expect(ids({ q: '巢' })).toEqual([101, 102]);
  expect(ids({ q: 'point rally' })).toEqual([103]);
  expect(ids({ q: 'point den' })).toEqual([]);
  expect(ids({ q: '巢' }, 'sites', 'de')).toEqual([]);
});

it('按种类、势力、难度筛；任务没有种类，不受它影响', () => {
  expect(ids({ kind: '31' })).toEqual([102]);
  expect(ids({ faction: '500011' })).toEqual([101]);
  expect(ids({ level: '3,5' })).toEqual([101, 102]);
  expect(ids({ kind: '31', level: '4' }, 'missions')).toEqual([8]);
});

it('同名的排在一起，再按难度', () => {
  const rows = [...list().sites].reverse();
  expect(sortByName(rows, ({ name }) => name.en!, 'en').map(({ id }) => id)).toEqual([
    101, 102, 103,
  ]);
});
