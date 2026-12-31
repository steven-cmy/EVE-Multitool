import { describe, expect, it } from 'vitest';
import {
  canBuild,
  entityAddress,
  readKill,
  readManual,
  readWar,
  stationAddress,
  systemAddress,
} from '../addresses';

const HEX32 = '0123456789abcdef0123456789abcdef';
const HEX40 = `${HEX32}01234567`;

it('地址的写法和游戏一致', () => {
  expect(systemAddress(30000142)).toBe('showinfo:5//30000142');
  expect(stationAddress(1529, 60003760)).toBe('showinfo:1529//60003760');
  expect(entityAddress('corporation', 98000001)).toBe('showinfo:2//98000001');
  expect(entityAddress('alliance', 99000001)).toBe('showinfo:16159//99000001');
  expect(entityAddress('character', 90000001)).toBe('showinfo:1377//90000001');
});

describe('自己填编号', () => {
  const channel = `joinChannel:player_${HEX32}`;
  it.each([
    ['joinChannel', `player_${HEX32}`, channel],
    ['joinChannel', HEX32.toUpperCase(), channel],
    ['joinChannel', ` joinChannel: player_${HEX32}//None//None `, channel],
    ['joinChannel', `<a href="${channel}//None//None">我的频道</a>`, channel],
    ['joinChannel', `&lt;url=${channel}&gt;我的频道&lt;/url&gt;`, channel],
    ['joinChannel', 'player_-123', 'joinChannel:player_-123'],
    ['joinChannel', '-26572540', 'joinChannel:-26572540'],
    ['overviewPreset', HEX40, `overviewPreset:${HEX40}//1`],
    ['overviewPreset', `overviewPreset:${HEX40}//1`, `overviewPreset:${HEX40}//1`],
    [
      'sharedSetting',
      `<font size="15"><a href="sharedSetting:${HEX40}//1//3">广播</a></font>`,
      `sharedSetting:${HEX40}//1//3`,
    ],
  ] as const)('%s %s', (kind, input, expected) => {
    expect(readManual(kind, input)).toBe(expected);
  });

  it.each([
    ['joinChannel', `player_${HEX32.slice(1)}`],
    ['joinChannel', '我的频道'],
    ['joinChannel', `overviewPreset:${HEX40}//1`],
    ['overviewPreset', HEX40.slice(1)],
    ['sharedSetting', HEX40],
    ['sharedSetting', ''],
  ] as const)('形状不对：%s %s', (kind, input) => {
    expect(readManual(kind, input)).toBeUndefined();
  });
});

it('击毁报告和战争认网址、链接和编号', () => {
  expect(readKill('https://zkillboard.com/kill/123456/')).toEqual({ id: 123456 });
  expect(readKill(' 123456 ')).toEqual({ id: 123456 });
  expect(readKill(`<a href="killReport:12:${HEX40}">x</a>`)).toEqual({ id: 12, hash: HEX40 });
  expect(readKill(`https://esi.evetech.net/killmails/12/${HEX40}/`)).toEqual({ id: 12, hash: HEX40 });
  expect(readKill('https://zkillboard.com/character/123/')).toBeUndefined();
  expect(readWar('warReport:77')).toBe(77);
  expect(readWar('0')).toBeUndefined();
});

it('分得清哪些只能从游戏里拿', () => {
  expect(canBuild('showinfo:34')).toBe(true);
  expect(canBuild('showinfo:1380//90000001')).toBe(true);
  expect(canBuild('showinfo:1529//60003760')).toBe(true);
  expect(canBuild('showinfo:35834//1040000000001')).toBe(false);
  expect(canBuild('joinChannel:player_1')).toBe(false);
  expect(canBuild('newKind:1')).toBe(false);
});
