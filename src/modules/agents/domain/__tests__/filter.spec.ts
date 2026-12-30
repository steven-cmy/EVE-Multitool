import { describe, expect, it } from 'vitest';
import {
  filterAgents,
  filterQuery,
  groupAgents,
  openGroup,
  parseFilter,
  sortRows,
  type FilterContext,
} from '../filter';
import { agentData } from './fixture';

const { agents, divisions } = agentData();
const parse = (query: Record<string, string>) => parseFilter(query, [...divisions.keys()]);
const context: FilterContext = {
  text: new Map(agents.map((agent) => [agent.id, `agent ${agent.id}\njita iv`])),
  securityOf: (id) => (id === 30000142 ? 'high' : id === 30000144 ? 'low' : undefined),
  isOpen: ({ id, kind }) => (kind === 'basic' ? id === 1 : undefined),
};
const find = (query: Record<string, string>) => {
  const { rows, hidden } = filterAgents(agents, parse(query), context);
  return { ids: rows.map(({ id }) => id), hidden };
};

describe('网址参数', () => {
  it('来回转换不变', () => {
    const query = {
      q: 'jita',
      locator: '1',
      open: '1',
      space: '1',
      all: '1',
      kind: 'basic,research',
      level: '3,4',
      division: '18,24',
      sec: 'high,null',
      faction: '500001',
      corp: '100',
      station: '60000001',
      system: '30000142',
      from: '30000144',
      view: 'stations',
    };
    expect(filterQuery(parse(query))).toEqual(query);
    expect(filterQuery(parse({}))).toEqual({});
  });
  it('认不出的值忽略', () => {
    expect(
      filterQuery(
        parse({ q: ' ', locator: 'yes', kind: 'x,epic', level: '0,9', division: '7', sec: 'a' }),
      ),
    ).toEqual({ kind: 'epic' });
    expect(filterQuery(parse({ corp: '-1', system: 'abc', from: '1.5', view: 'x' }))).toEqual({});
  });
});

it('数据还没到时，网址里的部门先留着', () => {
  expect(filterQuery(parseFilter({ division: '18,x,24', level: '4' }))).toEqual({
    division: '18,24',
    level: '4',
  });
});

describe('筛选', () => {
  it('活动和教程类默认不列，写出有几个；all 或点名种类时列出', () => {
    expect(find({})).toEqual({ ids: [1, 2, 3, 4, 6, 7, 9], hidden: 3 });
    expect(find({ all: '1' })).toEqual({ ids: [1, 2, 3, 4, 5, 6, 7, 8, 9, 11], hidden: 0 });
    expect(find({ kind: 'event' })).toEqual({ ids: [5, 11], hidden: 0 });
  });
  it('不同的项同时满足：定位加科研只剩两种都是的', () => {
    expect(find({ locator: '1' }).ids).toEqual([2, 4, 6]);
    expect(find({ locator: '1', kind: 'research' }).ids).toEqual([4]);
  });
  it('同一项里满足一个就行', () => {
    expect(find({ level: '3,4' })).toEqual({ ids: [1, 3], hidden: 1 });
    expect(find({ sec: 'low', division: '18,24' })).toEqual({ ids: [6], hidden: 1 });
  });
  it('太空、势力、军团、空间站、星系', () => {
    expect(find({ space: '1' })).toEqual({ ids: [7, 9], hidden: 1 });
    expect(find({ faction: '500002' }).ids).toEqual([4, 6]);
    expect(find({ corp: '101', station: '60000001' }).ids).toEqual([4]);
    expect(find({ system: '30000144' }).ids).toEqual([6]);
  });
  it('只看能接的时，判断不了的不列', () => {
    expect(find({ open: '1' })).toEqual({ ids: [1], hidden: 0 });
  });
  it('搜索不分大小写和全角，几个词都要有', () => {
    expect(find({ q: 'JITA　agent 3' }).ids).toEqual([3]);
    expect(find({ q: 'jita amarr' }).ids).toEqual([]);
  });
});

describe('合并', () => {
  it('按空间站：太空里的一处信标一行', () => {
    const groups = groupAgents(agents, 'stations');
    expect(groups.map(({ key, count }) => [key, count])).toEqual([
      ['60000001', 5],
      ['60000002', 2],
      ['site-500', 2],
      ['site-501', 1],
    ]);
    expect(groups[0]).toMatchObject({
      levels: [
        [4, 2],
        [3, 1],
        [2, 1],
        [1, 1],
      ],
      marks: ['locator', 'research'],
      corporations: [100, 101],
    });
  });
  it('按星系：不写空间站', () => {
    const groups = groupAgents(agents, 'systems');
    expect(groups.map(({ key, count }) => [key, count])).toEqual([
      ['30000142', 5],
      ['30000144', 2],
      ['30000145', 3],
    ]);
    expect(groups[0]!.stationID).toBeUndefined();
  });
  it('点数量后只剩这一处', () => {
    const [station, , site] = groupAgents(agents, 'stations');
    expect(openGroup(station!)).toEqual({ view: 'agents', station: 60000001 });
    expect(openGroup(site!)).toEqual({ view: 'agents', site: 500 });
    // 同一个星系里还有别的信标，不能混进来
    expect(find({ all: '1', site: '500' }).ids).toHaveLength(site!.count);
    expect(openGroup(groupAgents(agents, 'systems')[0]!)).toEqual({
      view: 'agents',
      system: 30000142,
    });
  });
});

it('没有值的升序降序都在最后，一样的保持原来的顺序', () => {
  const rows = [3, undefined, 1, 2, 1].map((value, at) => ({ value, at }));
  const order = (descending: boolean) =>
    sortRows(rows, ({ value }) => value, descending).map(({ at }) => at);
  expect(order(false)).toEqual([2, 4, 3, 0, 1]);
  expect(order(true)).toEqual([0, 3, 2, 4, 1]);
});
