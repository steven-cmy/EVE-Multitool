import { describe, expect, it } from 'vitest';
import { getUiIconUrl, pickUiIcon } from '../uiIcon';

const ids = new Set([1443, 1432]);

describe('界面图标地址', () => {
  it('有 iconID 且在列表里：本地路径', () => {
    expect(getUiIconUrl(1443, ids, '/')).toBe('/ui-icons/1443.png');
    expect(pickUiIcon(1443, 587, ids, '/')).toEqual({
      kind: 'local',
      url: '/ui-icons/1443.png',
    });
  });

  it('带子路径的 BASE_URL', () => {
    expect(getUiIconUrl(1432, ids, '/tools/')).toBe('/tools/ui-icons/1432.png');
  });

  it('iconID 不在列表里：回退到代表物品', () => {
    expect(getUiIconUrl(9999, ids, '/')).toBeUndefined();
    expect(pickUiIcon(9999, 587, ids, '/')).toEqual({ kind: 'type', typeId: 587 });
  });

  it('iconID 为 0（SDE 的占位）按没有处理', () => {
    expect(getUiIconUrl(0, new Set([0]), '/')).toBeUndefined();
  });

  it('没有 iconID：回退到代表物品；都没有则是通用图标', () => {
    expect(pickUiIcon(undefined, 587, ids, '/')).toEqual({ kind: 'type', typeId: 587 });
    expect(pickUiIcon(undefined, undefined, ids, '/')).toEqual({ kind: 'none' });
  });

  it('默认列表来自生成的 JSON，包含舰船分组图标 1443', () => {
    expect(getUiIconUrl(1443, undefined, '/')).toBe('/ui-icons/1443.png');
  });
});
