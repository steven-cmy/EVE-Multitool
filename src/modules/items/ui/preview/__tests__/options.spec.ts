// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { nextTick } from 'vue';
import { OPTIONS_KEY, PARTS, usePreviewOptions } from '../options';

describe('3D 预览的显示选项', () => {
  beforeEach(() => localStorage.clear());

  it('第一次打开时全部关闭', () => {
    const options = usePreviewOptions();
    expect(PARTS.map((part) => options.shown[part])).toEqual([false, false, false, false, false]);
    expect(options.kills).toBe(123);
  });

  it('记住上次的选择', async () => {
    const options = usePreviewOptions();
    options.shown.engines = true;
    options.kills = 7;
    await nextTick();
    expect(usePreviewOptions()).toMatchObject({
      shown: { engines: true, sky: false },
      kills: 7,
    });
  });

  it('存的内容坏了就用默认值', () => {
    localStorage.setItem(OPTIONS_KEY, '{"shown":{"sky":"yes"},"kills":5000}');
    expect(usePreviewOptions()).toMatchObject({ shown: { sky: false }, kills: 123 });
    localStorage.setItem(OPTIONS_KEY, 'oops');
    expect(usePreviewOptions().shown.sky).toBe(false);
  });
});
