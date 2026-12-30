// @vitest-environment jsdom
import { mount } from '@vue/test-utils';
import { nextTick } from 'vue';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Batch, report } from '../downloads';
import DownloadProgress from '../DownloadProgress.vue';

const open = (batch: Batch) =>
  mount(DownloadProgress, {
    props: { batch },
    global: {
      mocks: { $t: (key: string, params?: { file: string }) => `${key} ${params?.file ?? ''}` },
    },
  });
const wait = async (ms: number) => {
  vi.advanceTimersByTime(ms);
  await nextTick();
};

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

it('两条进度和文件名；很快就好的不显示', async () => {
  const batch = new Batch();
  batch.begin();
  const box = open(batch);
  report({ id: 'a', name: 'res:/a.dds', packed: 100, state: 'start', part: 0 });
  report({ id: 'a', name: 'res:/a.dds', packed: 100, state: 'going', part: 0.4 });
  await wait(200);
  expect(box.find('[data-test="downloads"]').exists()).toBe(false);
  await wait(100);
  expect(box.findAll('[role="progressbar"]').map((bar) => bar.attributes('aria-valuenow'))).toEqual(
    ['40', '40'],
  );
  expect(box.text()).toContain('a.dds');
  box.unmount();
  batch.end();
});
