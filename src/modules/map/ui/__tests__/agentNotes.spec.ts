// @vitest-environment jsdom
import { nextTick } from 'vue';
import { beforeEach, expect, it, vi } from 'vitest';

beforeEach(() => {
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
    removeItem: (key: string) => store.delete(key),
  });
  vi.resetModules();
});

it('默认开；只在关掉时存 0，重新打开页面还记得', async () => {
  const first = await import('../agentNotes');
  expect(first.agentNotes.value).toBe(true);
  first.agentNotes.value = false;
  await nextTick();
  expect(localStorage.getItem('map.local.agents')).toBe('0');

  vi.resetModules();
  const second = await import('../agentNotes');
  expect(second.agentNotes.value).toBe(false);
  second.agentNotes.value = true;
  await nextTick();
  expect(localStorage.getItem('map.local.agents')).toBeNull();
});
