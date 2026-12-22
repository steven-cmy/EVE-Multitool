import { describe, expect, it } from 'vitest';
import { POCHVEN } from '../classes';
import { createWormholesCollector } from '../../../../../scripts/wormholes.mjs';
import community from '../../data/community.json';
import { buildWormholeData, findSystem, type CommunityFile, type WormholesFile } from '../data';
import { filterQuery, filterSystems, parseFilter } from '../filter';

const file: WormholesFile = {
  names: { 31000005: { en: 'Thera', zh: '席拉' } },
  systems: [
    [31000005, 'Thera', 12, 0, 1, 10, 6],
    [31000001, 'J100001', 2, 900, 0, 11, 7],
    [31000002, 'J100002', 2, 0, 0, 11, 7],
  ],
  constellations: [
    [10, 'G-C00324', 20],
    [11, 'B-C00012', 21],
  ],
  regions: [
    [20, 'G-R00031'],
    [21, 'B-R00004'],
  ],
  types: [
    ['Z647', 1, 1, 960, 500e6, 62e6, 0],
    ['A239', 2, 8, 1440, 2e9, 375e6, 0],
    ['C729', 3, -1, 720, 1e9, 410e6, 0],
    ['K162', 4, 0, 0, 0, 0, 0],
  ],
  attributes: [],
  effects: [[900, 'pulsar', 2, [[1465, 1]]]],
};
const facts: CommunityFile = {
  date: '2026-01-01',
  destinations: {},
  origins: { Z647: [2], C729: [2] },
  statics: { J100001: 'A239', J100002: 'A239 X999' },
};
const planets = [[31000001, 13, 2, 2016, 1]] as Parameters<typeof buildWormholeData>[2];
const data = buildWormholeData(file, facts, planets);

describe('buildWormholeData', () => {
  it('拼出星系的星座、星域、效应、行星和固定洞；认不出的代码忽略', () => {
    const system = findSystem(data, 'j100001')!;
    expect(system).toMatchObject({ constellation: 'B-C00012', region: 'B-R00004' });
    expect(system.effect).toMatchObject({ key: 'pulsar', level: 2 });
    expect([...system.planets]).toEqual([
      [13, 2],
      [2016, 1],
    ]);
    expect(findSystem(data, '31000002')!.statics.map((type) => type.code)).toEqual(['A239']);
  });

  it('C729 通往波赫文，K162 没有去向', () => {
    expect(data.byCode.get('C729')!.target).toBe(POCHVEN);
    expect(data.byCode.get('K162')!.target).toBeUndefined();
  });

  it('游荡洞不含本等级的固定洞，按去向排序', () => {
    expect(data.wandering.get(2)!.map((type) => type.code)).toEqual(['Z647', 'C729']);
  });

  it('固定洞的来源补上所在等级，且不改动原始资料', () => {
    expect(data.byCode.get('A239')!.origins).toEqual([2]);
    expect(facts.origins).toEqual({ Z647: [2], C729: [2] });
  });
});

describe('官方名称', () => {
  it('效应、流浪者、波赫文的名称取自 SDE', () => {
    const collector = createWormholesCollector();
    collector.addType({
      typeID: 1,
      groupID: 995,
      name: { en: 'Wolf-Rayet Star', zh: '沃尔夫-拉叶星' },
    });
    collector.addType({ typeID: 2, groupID: 995, name: { en: 'EVE Gate' } });
    collector.addFaction({ factionID: 500024, name: { en: 'Drifters', zh: '流浪者' } });
    collector.addRegion({ regionID: 10000070, name: { en: 'Pochven', zh: '波赫文' } });
    expect(collector.finish().terms).toEqual({
      wolfRayet: { en: 'Wolf-Rayet Star', zh: '沃尔夫-拉叶星' },
      drifter: { en: 'Drifters', zh: '流浪者' },
      pochven: { en: 'Pochven', zh: '波赫文' },
    });
  });

  it('旧索引没有这些名称时留空，由界面显示英文原文', () => {
    expect(data.terms).toEqual({});
  });
});

describe('筛选', () => {
  const names = (query: Record<string, string>) =>
    filterSystems(data.systems, parseFilter(query)).map((system) => system.name);

  it('按等级、固定洞去向、效应、行星、破碎筛选', () => {
    expect(names({ class: '2' })).toEqual(['J100001', 'J100002']);
    expect(names({ to: '8', effect: 'none' })).toEqual(['J100002']);
    expect(names({ planets: '13,2016' })).toEqual(['J100001']);
    expect(names({ planets: '13,12' })).toEqual([]);
    expect(names({ shattered: '1' })).toEqual(['Thera']);
  });

  it('文字可搜星系、本地名称、星域和固定洞代码', () => {
    expect(names({ q: '席拉' })).toEqual(['Thera']);
    expect(names({ q: 'b-r00004' })).toEqual(['J100001', 'J100002']);
    expect(names({ q: 'a239' })).toEqual(['J100001', 'J100002']);
  });

  it('网址参数来回不变，认不出的值忽略', () => {
    const query = { q: 'sentinel ', class: '2,12', to: '8', effect: 'pulsar', shattered: '0' };
    expect(filterQuery(parseFilter(query))).toEqual(query);
    expect(filterQuery(parseFilter({ q: ' ', class: '99', effect: 'x', shattered: '2' }))).toEqual(
      {},
    );
  });
});

describe('community.json', () => {
  it('每个星系的固定洞都是合法代码', () => {
    const statics = Object.values(community.statics);
    expect(statics.length).toBeGreaterThan(2500);
    expect(statics.every((codes) => /^[A-Z]\d{3}( [A-Z]\d{3})*$/.test(codes))).toBe(true);
  });
});
