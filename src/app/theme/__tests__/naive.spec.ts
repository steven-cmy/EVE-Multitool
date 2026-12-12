import { describe, expect, it } from 'vitest';
import { BASE_ROOT_PX, rootPx } from '@/core/settings/settings';
import { scaleThemeOverrides } from '../naive';

describe('Naive 主题跟随基准字号', () => {
  it('标准档保持 14px', () => {
    expect(scaleThemeOverrides(rootPx('normal') / BASE_ROOT_PX).common?.fontSize).toBe('14px');
  });

  it('最大档的字号和控件高度一起放大', () => {
    const scaled = scaleThemeOverrides(rootPx('largest') / BASE_ROOT_PX);
    expect(scaled.common?.fontSize).toBe('18px');
    expect(scaled.common?.heightMedium).toBe('41.14px');
  });

  it('最小档同样缩小', () => {
    expect(scaleThemeOverrides(rootPx('smallest') / BASE_ROOT_PX).common?.fontSize).toBe('12px');
  });
});
