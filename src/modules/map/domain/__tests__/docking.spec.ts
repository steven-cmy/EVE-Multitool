import { describe, expect, it } from 'vitest';
import { matchesPlaces, placesOf, shipSize, structureAccess } from '../docking';

const GROUP = { blackOps: 898, jumpFreighter: 902, rorqual: 883, dread: 485, titan: 30 };
const TYPE = {
  astrahus: 35832,
  fortizar: 35833,
  keepstar: 35834,
  athanor: 35835,
  tatara: 35836,
  ansiblex: 35841,
};
const access = (type: keyof typeof TYPE, group: keyof typeof GROUP) =>
  structureAccess(TYPE[type], shipSize(GROUP[group]));

describe('可停靠和只能驻留', () => {
  it('空堡：黑隐特勤舰和战略货舰能停，旗舰只能驻留', () => {
    expect(access('astrahus', 'blackOps')).toBe('dock');
    expect(access('astrahus', 'jumpFreighter')).toBe('dock');
    expect(access('astrahus', 'dread')).toBe('tether');
    expect(access('astrahus', 'titan')).toBe('tether');
  });
  it('塔塔拉能停长须鲸，阿塔诺不能；铁壁停旗舰，星城才停泰坦', () => {
    expect(access('athanor', 'rorqual')).toBe('tether');
    expect(access('tatara', 'rorqual')).toBe('dock');
    expect(access('tatara', 'dread')).toBe('tether');
    expect(access('fortizar', 'dread')).toBe('dock');
    expect(access('fortizar', 'titan')).toBe('tether');
    expect(access('keepstar', 'titan')).toBe('dock');
  });
  it('跳桥这类建筑既不能停靠也不能驻留', () => {
    expect(access('ansiblex', 'blackOps')).toBeUndefined();
  });
  it('一个星系的汇总和筛选；泰坦停不进 NPC 空间站', () => {
    const structures = [
      { id: 1, name: 'A', systemID: 1, typeID: TYPE.astrahus },
      { id: 2, name: 'B', systemID: 1, typeID: TYPE.ansiblex },
    ];
    const dread = placesOf(0, structures, 'capital');
    expect(dread).toMatchObject({ stations: 0, dock: [], tether: [{ id: 1 }] });
    expect(matchesPlaces(dread, 'any')).toBe(true);
    expect(matchesPlaces(dread, 'station')).toBe(false);
    expect(matchesPlaces(dread, 'dock')).toBe(false);
    expect(matchesPlaces(dread, 'tether')).toBe(true);
    expect(placesOf(3, [], 'supercapital').stations).toBe(0);
    expect(matchesPlaces(placesOf(3, [], 'capital'), 'dock')).toBe(true);
    expect(matchesPlaces(placesOf(0, structures, 'subcapital'), 'station')).toBe(false);
  });
});
