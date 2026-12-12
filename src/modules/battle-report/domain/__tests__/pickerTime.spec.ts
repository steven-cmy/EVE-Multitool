import { describe, expect, it } from 'vitest';
import { pickerValueToUtc, utcToPickerValue } from '../pickerTime';

describe('pickerTime', () => {
  it('转换后再转回来不变，而且控件里的本地墙上时间等于 UTC 时间', () => {
    for (const utc of [Date.UTC(2026, 0, 15, 3, 30), Date.UTC(2026, 6, 1, 23, 59), Date.UTC(2026, 11, 6, 0, 0)]) {
      const shown = new Date(utcToPickerValue(utc));
      const real = new Date(utc);
      expect([shown.getFullYear(), shown.getMonth(), shown.getDate(), shown.getHours(), shown.getMinutes()]).toEqual([
        real.getUTCFullYear(),
        real.getUTCMonth(),
        real.getUTCDate(),
        real.getUTCHours(),
        real.getUTCMinutes(),
      ]);
      expect(pickerValueToUtc(utcToPickerValue(utc))).toBe(utc);
    }
  });
});
