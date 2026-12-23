// @vitest-environment jsdom
import './virtualScrollEnv';
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { createMemoryHistory, createRouter } from 'vue-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/core/i18n';
import type { MarketWalkResult } from '@/core/capabilities/prices';
import AppraisalView from '../AppraisalView.vue';

const TYPE = 9_000_001;

vi.mock('@/core/sde', async (original) => ({
  ...(await original<typeof import('@/core/sde')>()),
  findTypeByExactName: async (name: string) => (name === 'Widget' ? TYPE : undefined),
  getType: async (id: number) => ({ typeID: id, volume: 2.5, name: { en: 'Widget' } }),
  getSearchRowMap: async () => new Map(),
  listRegions: async () => [],
  getSolarSystem: async () => undefined,
}));

const fill = (average: number) => ({ filled: 10, total: average * 10, average, short: false });
const live = { buy: 18, sell: 20 };
const walkBatch = vi.fn(async (_location: unknown, items: { typeId: number }[]) => {
  const results = new Map<number, MarketWalkResult>();
  for (const item of items) {
    results.set(item.typeId, { buy: fill(live.buy), sell: fill(live.sell) });
  }
  return { results, viaBackend: true };
});
vi.mock('@/core/capabilities/prices', async (original) => ({
  ...(await original<typeof import('@/core/capabilities/prices')>()),
  getMarketWalkBatch: (...args: Parameters<typeof walkBatch>) => walkBatch(...args),
  getReferencePrices: async () => new Map(),
}));

const shared = vi.hoisted(() => ({
  read: vi.fn(),
  create: vi.fn(),
  available: vi.fn(() => true),
}));
vi.mock('@/core/backend/share', async (original) => ({
  ...(await original<typeof import('@/core/backend/share')>()),
  readSnapshot: (...args: unknown[]) => shared.read(...args),
  createSnapshot: (...args: unknown[]) => shared.create(...args),
  shareAvailable: () => shared.available(),
}));

const copied = vi.hoisted(() => ({ copy: vi.fn<(text: string) => Promise<boolean>>(async () => true) }));
vi.mock('@/shared/copyText', () => ({ copyText: (text: string) => copied.copy(text) }));

const snapshotData = {
  v: 1,
  savedAt: Date.UTC(2026, 11, 20, 12, 0, 0),
  mode: 'exact',
  pricing: 'walk',
  location: { mode: 'hub', hubKey: 'jita', regionId: 10000002 },
  rows: [
    {
      key: String(TYPE),
      kind: 'market',
      typeID: TYPE,
      quantity: 10,
      buy: 9,
      sell: 12.5,
      priced: true,
      buyFill: { filled: 10, total: 90, average: 9, short: false },
      sellFill: { filled: 10, total: 125, average: 12.5, short: false },
    },
  ],
  unrecognized: [],
};

const makeRouter = () =>
  createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/appraisal', name: 'appraisal', component: { template: '<div />' } },
      { path: '/type/:typeid', name: 'types-showinfo', component: { template: '<div />' } },
    ],
  });

const mountAt = async (path: string) => {
  const router = makeRouter();
  await router.push(path);
  await router.isReady();
  const wrapper = mount(AppraisalView, {
    global: { plugins: [createPinia(), i18n, router], stubs: { MarketLocationPicker: true, TypeImage: true } },
  });
  return { wrapper, router };
};

describe('估价页：分享快照', () => {
  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
    walkBatch.mockClear();
    shared.read.mockReset();
    shared.create.mockReset();
    shared.available.mockReturnValue(true);
    copied.copy.mockClear();
    live.buy = 18;
    live.sell = 20;
    i18n.global.locale.value = 'en-US';
  });

  it('打开分享链接：默认显示当时的价格，不去取实时价格', async () => {
    shared.read.mockResolvedValue({ id: 'abc', kind: 'appraisal', createdAt: 1, expiresAt: null, data: snapshotData });
    const { wrapper } = await mountAt('/appraisal?share=abc');
    await flushPromises();
    await vi.waitFor(() => expect(wrapper.findAll('tbody tr')).toHaveLength(1));
    expect(shared.read).toHaveBeenCalledWith('abc');
    expect(wrapper.find('[data-test="snapshot-banner"]').exists()).toBe(true);
    expect(wrapper.text()).toContain('Widget');
    expect(wrapper.text()).toContain('12.50');
    expect(wrapper.text()).not.toContain('20.00');
    expect(walkBatch).not.toHaveBeenCalled();
    // 分享过了：按钮直接是「复制链接」
    expect(wrapper.find('[data-test="share-button"]').text()).toBe('Copy link');
  });

  it('切到实时价格才取价，再切回来恢复当时的价格', async () => {
    shared.read.mockResolvedValue({ id: 'abc', kind: 'appraisal', createdAt: 1, expiresAt: null, data: snapshotData });
    const { wrapper } = await mountAt('/appraisal?share=abc');
    await vi.waitFor(() => expect(wrapper.findAll('tbody tr')).toHaveLength(1));
    wrapper.find('[data-test="view-live"] input').element.dispatchEvent(new Event('change'));
    await vi.waitFor(() => expect(walkBatch).toHaveBeenCalledTimes(1));
    await flushPromises();
    expect(wrapper.text()).toContain('20.00');
    expect(wrapper.text()).not.toContain('12.50');
    wrapper.find('[data-test="view-snapshot"] input').element.dispatchEvent(new Event('change'));
    await flushPromises();
    expect(wrapper.text()).toContain('12.50');
    expect(wrapper.text()).not.toContain('20.00');
    expect(walkBatch).toHaveBeenCalledTimes(1);
  });

  it('快照不存在或读不出来：显示错误，不显示表格', async () => {
    shared.read.mockResolvedValue(undefined);
    const missing = await mountAt('/appraisal?share=gone');
    await flushPromises();
    expect(missing.wrapper.text()).toContain('was not found');
    expect(missing.wrapper.findAll('tbody tr')).toHaveLength(0);

    shared.read.mockResolvedValue({ id: 'bad', kind: 'appraisal', createdAt: 1, expiresAt: null, data: { v: 99 } });
    const bad = await mountAt('/appraisal?share=bad');
    await flushPromises();
    expect(bad.wrapper.text()).toContain('cannot be read');
  });

  it('打不开的分享链接之后重新估价：错误和地址里的 share 都去掉', async () => {
    shared.read.mockResolvedValue(undefined);
    const { wrapper, router } = await mountAt('/appraisal?share=gone');
    await flushPromises();
    expect(wrapper.text()).toContain('was not found');
    await wrapper.find('textarea').setValue('Widget 10');
    await wrapper.find('.appraisal-actions button').trigger('click');
    await vi.waitFor(() => expect(wrapper.findAll('tbody tr')).toHaveLength(1));
    expect(wrapper.text()).not.toContain('was not found');
    expect(router.currentRoute.value.query.share).toBeUndefined();
  });

  it('快照还没读完就回到普通估价页：晚到的快照不再显示', async () => {
    let release: (value: unknown) => void = () => {};
    shared.read.mockReturnValue(new Promise((resolve) => (release = resolve)));
    const { wrapper, router } = await mountAt('/appraisal?share=abc');
    await flushPromises();
    await router.push('/appraisal');
    await flushPromises();
    release({ id: 'abc', kind: 'appraisal', createdAt: 1, expiresAt: null, data: snapshotData });
    await flushPromises();
    expect(wrapper.find('[data-test="snapshot-banner"]').exists()).toBe(false);
    expect(wrapper.findAll('tbody tr')).toHaveLength(0);
  });

  it('分享时没有全部保存：打开的人看到提示', async () => {
    shared.read.mockResolvedValue({
      id: 'abc', kind: 'appraisal', createdAt: 1, expiresAt: null, data: { ...snapshotData, totalRows: 3500 },
    });
    const { wrapper } = await mountAt('/appraisal?share=abc');
    await flushPromises();
    expect(wrapper.find('[data-test="share-cut"]').text()).toContain('3500');
  });

  it('后端没启用分享时给出说明', async () => {
    const { ShareError } = await import('@/core/backend/share');
    shared.read.mockRejectedValue(new ShareError('offline'));
    const { wrapper } = await mountAt('/appraisal?share=abc');
    await flushPromises();
    expect(wrapper.text()).toContain('not available on this server');
  });

  it('分享：存快照、自动复制链接，按钮变成复制链接；结果变了又回到分享', async () => {
    sessionStorage.setItem('appraisal-session', JSON.stringify({ text: 'Widget 10', mode: 'exact', submitted: 'Widget 10' }));
    shared.create.mockResolvedValue('newId1234567');
    const { wrapper } = await mountAt('/appraisal');
    await vi.waitFor(() => expect(wrapper.findAll('tbody tr')).toHaveLength(1));
    await flushPromises();
    const button = () => wrapper.find('[data-test="share-button"]');
    expect(button().text()).toBe('Share');
    await button().trigger('click');
    await flushPromises();
    expect(shared.create).toHaveBeenCalledTimes(1);
    const [kind, data] = shared.create.mock.calls[0] as [string, { rows: { typeID: number; sell: number }[] }];
    expect(kind).toBe('appraisal');
    expect(data.rows[0]).toMatchObject({ typeID: TYPE, sell: 20 });
    expect(copied.copy).toHaveBeenCalledTimes(1);
    expect(copied.copy.mock.calls[0]![0]).toMatch(/\/appraisal\?share=newId1234567$/);
    expect(button().text()).toBe('Copy link');
    // 再点只复制，不再存一份
    await button().trigger('click');
    await flushPromises();
    expect(shared.create).toHaveBeenCalledTimes(1);
    expect(copied.copy).toHaveBeenCalledTimes(2);
  });

  /** 系数输入框：失去焦点才提交 */
  const setCoefficient = async (wrapper: Awaited<ReturnType<typeof mountAt>>['wrapper'], value: string) => {
    const input = wrapper.find('[data-test="coefficient"] input');
    await input.trigger('focus');
    await input.setValue(value);
    await input.trigger('blur');
    await flushPromises();
  };

  it('系数：价格、小计、合计和复制都乘系数并高亮，不重新取价；改了系数要重新分享', async () => {
    sessionStorage.setItem('appraisal-session', JSON.stringify({ text: 'Widget 10', mode: 'exact', submitted: 'Widget 10' }));
    shared.create.mockResolvedValue('newId1234567');
    const { wrapper } = await mountAt('/appraisal');
    await vi.waitFor(() => expect(wrapper.findAll('tbody tr')).toHaveLength(1));
    await flushPromises();
    expect(wrapper.find('[data-test="coefficient-note"]').exists()).toBe(false);
    expect(wrapper.findAll('.appraisal-adjusted')).toHaveLength(0);
    await wrapper.find('[data-test="share-button"]').trigger('click');
    await flushPromises();

    await setCoefficient(wrapper, '90');
    expect(wrapper.find('[data-test="coefficient-note"]').text()).toContain('90%');
    const cells = wrapper.findAll('tbody tr td').map((td) => td.text());
    expect(cells.slice(3, 7)).toEqual(['16.20', '18.00', '162.00', '180.00']);
    expect(wrapper.findAll('tbody .appraisal-adjusted')).toHaveLength(4);
    expect(wrapper.find('.appraisal-totals').text()).toContain('162.00');
    expect(wrapper.find('.appraisal-totals').text()).toContain('×90%');
    expect(walkBatch).toHaveBeenCalledTimes(1);
    copied.copy.mockClear();
    await wrapper.find('.appraisal-totals .price--copy').trigger('click');
    expect(copied.copy).toHaveBeenCalledWith('162');

    expect(wrapper.find('[data-test="share-button"]').text()).toBe('Share');
    await wrapper.find('[data-test="share-button"]').trigger('click');
    await flushPromises();
    expect(shared.create.mock.calls[1]![1]).toMatchObject({ coefficient: 90, rows: [{ sell: 20 }] });
    expect(localStorage.getItem('appraisal-coefficient')).toBe('90');

    // 清空输入框回到 100%
    await setCoefficient(wrapper, '');
    expect(wrapper.find('[data-test="coefficient-note"]').exists()).toBe(false);
    expect((wrapper.find('[data-test="coefficient"] input').element as HTMLInputElement).value).toBe('100');
  });

  it('打开带系数的快照：按快照的系数显示且不能改，不覆盖自己的系数；旧快照按 100%', async () => {
    localStorage.setItem('appraisal-coefficient', '80');
    shared.read.mockImplementation(async (id: string) => ({
      id, kind: 'appraisal', createdAt: 1, expiresAt: null, data: id === 'old' ? snapshotData : { ...snapshotData, coefficient: 50 },
    }));
    const { wrapper, router } = await mountAt('/appraisal?share=new');
    await vi.waitFor(() => expect(wrapper.findAll('tbody tr')).toHaveLength(1));
    await flushPromises();
    expect(wrapper.text()).toContain('6.25');
    expect(wrapper.find('[data-test="snapshot-banner"]').text()).toContain('Coefficient 50%');
    const input = () => wrapper.find('[data-test="coefficient"] input').element as HTMLInputElement;
    expect(input().disabled).toBe(true);

    await router.push('/appraisal?share=old');
    await vi.waitFor(() => expect(wrapper.text()).toContain('12.50'));
    expect(wrapper.find('[data-test="coefficient-note"]').exists()).toBe(false);

    await router.push('/appraisal');
    await flushPromises();
    expect(input().value).toBe('80');
    expect(input().disabled).toBe(false);
    expect(localStorage.getItem('appraisal-coefficient')).toBe('80');
  });

  it('后端不提供分享时不显示分享按钮；保存失败显示原因', async () => {
    sessionStorage.setItem('appraisal-session', JSON.stringify({ text: 'Widget 10', mode: 'exact', submitted: 'Widget 10' }));
    shared.available.mockReturnValue(false);
    const off = await mountAt('/appraisal');
    await vi.waitFor(() => expect(off.wrapper.findAll('tbody tr')).toHaveLength(1));
    expect(off.wrapper.find('[data-test="share-button"]').exists()).toBe(false);

    shared.available.mockReturnValue(true);
    const { ShareError } = await import('@/core/backend/share');
    shared.create.mockRejectedValue(new ShareError('rate_limited'));
    const on = await mountAt('/appraisal');
    await vi.waitFor(() => expect(on.wrapper.findAll('tbody tr')).toHaveLength(1));
    await flushPromises();
    await on.wrapper.find('[data-test="share-button"]').trigger('click');
    await flushPromises();
    expect(on.wrapper.find('[data-test="share-error"]').text()).toContain('Too many shares');
    expect(on.wrapper.find('[data-test="share-button"]').text()).toBe('Share');
  });
});
