import { describe, expect, it } from 'vitest';
import { buildAgentData, isHidden, marksOf } from '../data';
import { AGENTS, agentData, NAMES, SITES, systemOf } from './fixture';

const ids = (rows: readonly { id: number }[] | undefined) => rows?.map(({ id }) => id);

describe('代理人数据', () => {
  const data = agentData();
  it('一个代理人可以有两个图标，一群人的图标顺序固定', () => {
    expect(data.byID.get(4)).toMatchObject({ kind: 'research', locator: true });
    expect(data.byID.get(4)!.marks).toEqual(['locator', 'research']);
    expect(data.byID.get(1)!.marks).toEqual([]);
    expect(marksOf(data.agents)).toEqual(['locator', 'research', 'warfare', 'epic']);
  });
  it('空间站名单：定位在前，然后是科研，再按等级从高到低', () => {
    expect(ids(data.byStation.get(60000001))).toEqual([4, 2, 3, 1, 5]);
  });
  it('太空里的按星系找，没有空间站；信标没有名称时是空对象', () => {
    expect(ids(data.inSpace.get(30000145))).toEqual([9, 7, 8]);
    expect(data.byID.get(7)).toMatchObject({ systemID: 30000145, site: { id: 500, scan: true } });
    expect(data.byID.get(7)!.stationID).toBeUndefined();
    expect(data.byID.get(9)!.site).toEqual({ id: 501, systemID: 30000145, name: {}, scan: false });
  });
  it('查不到星系的空间站跳过，认不出的种类当作活动', () => {
    expect(data.byID.has(10)).toBe(false);
    expect(data.byID.get(11)!.kind).toBe('event');
    expect(ids(data.agents.filter(isHidden))).toEqual([5, 8, 11]);
  });
  it('科研领域带着数据核心', () => {
    expect(data.byID.get(3)!.fields.map(({ datacoreID }) => datacoreID)).toEqual([20415, 0]);
    expect(data.byID.get(1)!.fields).toEqual([]);
  });
  it('没有名字文件的语言用英文名，个别不同的用例外', () => {
    const german = agentData('de');
    expect(german.byID.get(1)!.name).toBe('Agent 1');
    expect(german.byID.get(2)!.name).toBe('Zwei');
    expect(data.byID.get(2)!.name).toBe('Agent 2');
  });
  it('名字的数量对不上时报错', () => {
    const short = { ...NAMES, names: NAMES.names.slice(1) };
    expect(() => buildAgentData(AGENTS, short, SITES, 'en', systemOf)).toThrow(/do not match/);
  });
});
