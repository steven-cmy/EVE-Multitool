// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { nextTick } from 'vue';
import { EVENTS } from '../modelApi';
import { OPTIONS_KEY, PARTS, switchEvent, usePreviewOptions } from '../options';

describe('3D 预览的显示选项', () => {
  beforeEach(() => localStorage.clear());

  it('第一次打开时全部关闭', () => {
    const options = usePreviewOptions();
    expect(PARTS.map((part) => options.shown[part])).toEqual([false, false, false, false]);
    expect(options).toMatchObject({ kills: 123, flight: 'still', sky: '', gate: true });
    expect(EVENTS.map((id) => options.events[id])).toEqual([false, false, false, false, false]);
  });

  it('两种断开的星门只能开一个，别的互不影响，都记住', async () => {
    const { events } = usePreviewOptions();
    switchEvent(events, 'corruption', true);
    switchEvent(events, 'disconnectedTriglavian', true);
    switchEvent(events, 'disconnectedEmpire', true);
    await nextTick();
    const saved = usePreviewOptions().events;
    expect(EVENTS.filter((id) => saved[id])).toEqual(['corruption', 'disconnectedEmpire']);
    switchEvent(saved, 'disconnectedEmpire', false);
    expect(EVENTS.filter((id) => saved[id])).toEqual(['corruption']);
  });

  it('记住上次的选择', async () => {
    const options = usePreviewOptions();
    options.shown.killmark = true;
    options.flight = 'moving';
    options.sky = 'res:/a.dds';
    options.kills = 7;
    options.gate = false;
    await nextTick();
    expect(usePreviewOptions()).toMatchObject({
      shown: { killmark: true, sky: false },
      flight: 'moving',
      sky: 'res:/a.dds',
      kills: 7,
      gate: false,
    });
  });

  it('存的内容坏了就用默认值', () => {
    localStorage.setItem(
      OPTIONS_KEY,
      '{"shown":{"sky":"yes"},"kills":5000,"flight":"warp","sky":3}',
    );
    expect(usePreviewOptions()).toMatchObject({
      shown: { sky: false },
      kills: 123,
      flight: 'still',
      sky: '',
    });
    localStorage.setItem(OPTIONS_KEY, 'oops');
    expect(usePreviewOptions().shown.sky).toBe(false);
  });
});
