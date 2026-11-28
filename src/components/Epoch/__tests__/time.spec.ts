import { describe, expect, it } from 'vitest';
import {
  applyDelta,
  isValidSeconds,
  offsetAt,
  parseSeconds,
  pickerValueToUtc,
  utcToPickerValue,
} from '../time';

/** 2027-01-15T08:00:00Z */
const BASE = 1800000000;

describe('parseSeconds', () => {
  it('接受数字与数字字符串', () => {
    expect(parseSeconds('1800000000')).toBe(BASE);
    expect(parseSeconds(BASE)).toBe(BASE);
  });

  it('0 与负数都是合法时间戳', () => {
    expect(parseSeconds('0')).toBe(0);
    expect(parseSeconds('-6840000000')).toBe(-6840000000);
  });

  it('拒绝空串、undefined、非数字与超出 Date 范围的值', () => {
    expect(parseSeconds('')).toBeUndefined();
    expect(parseSeconds('   ')).toBeUndefined();
    expect(parseSeconds(undefined)).toBeUndefined();
    expect(parseSeconds(null)).toBeUndefined();
    expect(parseSeconds('abc')).toBeUndefined();
    expect(parseSeconds('NaN')).toBeUndefined();
    expect(parseSeconds(Number.NaN)).toBeUndefined();
    expect(parseSeconds(1e15)).toBeUndefined();
  });
});

describe('isValidSeconds', () => {
  it('Date 可表示范围内为 true', () => {
    expect(isValidSeconds(0)).toBe(true);
    expect(isValidSeconds(BASE)).toBe(true);
    expect(isValidSeconds(-6840000000)).toBe(true);
  });

  it('越界与非有限值为 false', () => {
    expect(isValidSeconds(Number.NaN)).toBe(false);
    expect(isValidSeconds(Number.POSITIVE_INFINITY)).toBe(false);
    expect(isValidSeconds(8.64e12 + 1)).toBe(false);
  });
});

describe('applyDelta / 固定时长单位', () => {
  it('加一天', () => {
    expect(applyDelta(BASE, { day: 1 })).toBe(BASE + 86400);
  });

  it('时、分、秒组合', () => {
    expect(applyDelta(BASE, { hour: 2, minute: 30, second: 5 })).toBe(
      BASE + 2 * 3600 + 30 * 60 + 5,
    );
  });

  it('周', () => {
    expect(applyDelta(BASE, { week: 1 })).toBe(BASE + 604800);
  });

  it('负数与零值', () => {
    expect(applyDelta(BASE, { day: -1 })).toBe(BASE - 86400);
    expect(applyDelta(BASE, {})).toBe(BASE);
  });
});

describe('applyDelta / 自然年月', () => {
  it('+1 年落在同月同日同时刻', () => {
    const target = applyDelta(BASE, { year: 1 });
    expect(target).toBe(1831536000);
    expect(new Date(target * 1000).toISOString()).toBe('2028-01-15T08:00:00.000Z');
  });

  it('+12 个月与 +1 年一致', () => {
    expect(applyDelta(BASE, { month: 12 })).toBe(applyDelta(BASE, { year: 1 }));
  });

  it('1 月 31 日 + 1 个月按 JS 规则落到 3 月 3 日', () => {
    const jan31 = Date.UTC(2027, 0, 31) / 1000;
    const target = applyDelta(jan31, { month: 1 });
    expect(new Date(target * 1000).toISOString()).toBe('2027-03-03T00:00:00.000Z');
  });

  it('12 月 31 日 + 2 个月落到次年 3 月 2 日（2028 闰年）', () => {
    const dec31 = Date.UTC(2027, 11, 31) / 1000;
    const target = applyDelta(dec31, { month: 2 });
    expect(new Date(target * 1000).toISOString()).toBe('2028-03-02T00:00:00.000Z');
  });

  it('闰日 + 1 年落到 3 月 1 日', () => {
    const feb29 = Date.UTC(2028, 1, 29) / 1000;
    const target = applyDelta(feb29, { year: 1 });
    expect(new Date(target * 1000).toISOString()).toBe('2029-03-01T00:00:00.000Z');
  });

  it('年月与固定时长可以组合', () => {
    const calendarPart = applyDelta(BASE, { year: 1, month: 2 });
    const expected = calendarPart + 86400 + 3600;
    expect(applyDelta(BASE, { year: 1, month: 2, day: 1, hour: 1 })).toBe(expected);
  });

  it('超出 Date 范围返回 NaN', () => {
    expect(applyDelta(BASE, { year: 1000000 })).toBeNaN();
  });
});

describe('时区偏移换算', () => {
  it('offsetAt 与 Date#getTimezoneOffset 一致', () => {
    for (const ms of [Date.UTC(2027, 0, 15), Date.UTC(2027, 6, 15)]) {
      expect(offsetAt(ms)).toBe(new Date(ms).getTimezoneOffset() * 60000);
    }
  });

  it('有夏令时的时区里，冬夏偏移不同', () => {
    const winter = offsetAt(Date.UTC(2027, 0, 15));
    const summer = offsetAt(Date.UTC(2027, 6, 15));
    const diff = Math.abs(winter - summer);
    // 无 DST 的时区差值为 0；有 DST 的时区差值至少 1 小时
    expect(diff === 0 || diff >= 3600000).toBe(true);
  });

  it('UTC 显示值与真实 UTC 往返一致', () => {
    const utc = Date.UTC(2027, 6, 15, 12, 0, 0);
    expect(pickerValueToUtc(utcToPickerValue(utc))).toBe(utc);
  });
});
