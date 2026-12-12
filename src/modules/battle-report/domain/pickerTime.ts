/**
 * 日期时间选择控件的值是「本地时区墙上时间」的毫秒数；
 * 要让它显示 UTC 的数字，就按该时刻的时区偏移（UTC − 本地）平移。
 */
const offsetAt = (ms: number): number => new Date(ms).getTimezoneOffset() * 60000;

export const utcToPickerValue = (utcMs: number): number => utcMs + offsetAt(utcMs);

/** `utcToPickerValue` 的逆运算 */
export const pickerValueToUtc = (pickerMs: number): number => pickerMs - offsetAt(pickerMs);
