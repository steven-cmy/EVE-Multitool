// @vitest-environment jsdom
import { mount } from '@vue/test-utils';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import MapCompass from '../MapCompass.vue';

const make = () =>
  mount(MapCompass, { props: { turn: 30 }, global: { mocks: { $t: (k: string) => k } } });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['performance'] });
});
afterEach(() => {
  vi.useRealTimers();
});

it('单击马上转正，紧接着的第二下转到俯视；第三下重新算', async () => {
  const compass = make();
  await compass.trigger('click');
  expect(compass.emitted()).toMatchObject({ north: [[]] });
  vi.advanceTimersByTime(200);
  await compass.trigger('click');
  expect(compass.emitted('top')).toHaveLength(1);
  vi.advanceTimersByTime(200);
  await compass.trigger('click');
  expect(compass.emitted('north')).toHaveLength(2);
  expect(compass.emitted('top')).toHaveLength(1);
});

it('隔得久的两下是两次单击', async () => {
  const compass = make();
  await compass.trigger('click');
  vi.advanceTimersByTime(600);
  await compass.trigger('click');
  expect(compass.emitted('north')).toHaveLength(2);
  expect(compass.emitted('top')).toBeUndefined();
});

it('键盘 Shift+Enter 直接俯视', async () => {
  const compass = make();
  await compass.trigger('keydown', { key: 'Enter', shiftKey: true });
  expect(compass.emitted('top')).toHaveLength(1);
  expect(compass.emitted('north')).toBeUndefined();
});
