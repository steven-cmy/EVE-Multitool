// @vitest-environment jsdom
/** 船画出来以后，在后台下载它的残骸 */
import { flushPromises, shallowMount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, expect, it, vi } from 'vitest';
import i18n from '@/core/i18n';
import HudButton from '@/shared/hud/HudButton.vue';
import type { PreloadJob } from '../../preview/simple/preloadFiles';
import PreviewTab from '../PreviewTab.vue';

const calls = vi.hoisted(() => ({
  allowed: true,
  wreck: [] as ((wreck?: { id: number; name: object }) => void)[],
  model: [] as { target: object; done: (data: object) => void }[],
  jobs: [] as (readonly PreloadJob[])[],
  stop: vi.fn(),
  urls: vi.fn(async () => ['/a']),
}));
vi.mock('@/shared/preload/preloadAllowed', () => ({ preloadAllowed: () => calls.allowed }));
vi.mock('../../preview/fillBelow', async () => {
  const { ref } = await import('vue');
  return { useFillBelow: () => ref(300) };
});
vi.mock('../../preview/simple/preloadFiles', () => ({
  preloadFiles: (jobs: readonly PreloadJob[]) => {
    calls.jobs.push(jobs);
    return calls.stop;
  },
}));
vi.mock('../../preview/modelApi', async (original) => ({
  ...(await original<typeof import('../../preview/modelApi')>()),
  modelSubject: async () => ({ ships: [{ id: 587, name: {} }] }),
  modelSize: async () => 1,
  modelUrls: calls.urls,
  loadSkins: async () => [],
  loadParts: async () => null,
  loadWreck: () => new Promise((done) => calls.wreck.push(done)),
  loadModel: (target: object) => new Promise((done) => calls.model.push({ target, done })),
}));
vi.mock('../../preview/ModelScene', () => ({
  UnsupportedError: class extends Error {},
  ModelScene: class {
    poses = [];
    counts = () => ({});
    view = () => undefined;
    openGate() {}
    fly() {}
    show() {}
    setKills() {}
    setLogo() {}
    dispose() {}
  },
}));

const WRECK = { id: 26550, name: { en: 'Wreck' } };
const data = { recipe: { events: [], sky: '' }, textures: new Map() };
const open = async () => {
  const tab = shallowMount(PreviewTab, {
    props: { type: { typeID: 587, name: {}, groupID: 25 } as never },
    global: { plugins: [i18n], renderStubDefaultSlot: true },
  });
  await flushPromises();
  return tab;
};
const drawn = async () => {
  calls.model[calls.model.length - 1]!.done(data);
  await flushPromises();
};
const known = async () => {
  calls.wreck[calls.wreck.length - 1]!(WRECK);
  await flushPromises();
};

beforeEach(() => {
  setActivePinia(createPinia());
  calls.allowed = true;
  for (const list of [calls.wreck, calls.model, calls.jobs]) list.length = 0;
  calls.stop.mockClear();
  calls.urls.mockClear();
});

it.each([
  ['before', [known, drawn]],
  ['after', [drawn, known]],
])('starts once when the wreck is known %s the ship is drawn', async (_, [first, second]) => {
  const tab = await open();
  await first!();
  expect(calls.jobs).toHaveLength(0);
  await second!();
  expect(calls.jobs).toHaveLength(1);
  await calls.jobs[0]![0]!.files();
  expect(calls.urls).toHaveBeenCalledWith({ ship: WRECK.id, events: [] }, 'large');
  calls.stop.mockClear();
  tab.unmount();
  expect(calls.stop).toHaveBeenCalled();
});

it('stops when the wreck itself is opened, and does not start again there', async () => {
  const tab = await open();
  await known();
  await drawn();
  calls.stop.mockClear();
  const button = tab
    .findAllComponents(HudButton)
    .find((item) => item.attributes('data-test') === 'preview-wreck')!;
  button.vm.$emit('click');
  await flushPromises();
  expect(calls.stop).toHaveBeenCalled();
  expect(calls.model[calls.model.length - 1]!.target).toMatchObject({ ship: WRECK.id });
  await drawn();
  expect(calls.jobs).toHaveLength(1);
});

it('leaves it on a slow network, and without a wreck', async () => {
  calls.allowed = false;
  await open();
  await known();
  await drawn();
  calls.allowed = true;
  await open();
  await drawn();
  calls.wreck[calls.wreck.length - 1]!(undefined);
  await flushPromises();
  expect(calls.jobs).toHaveLength(0);
});
