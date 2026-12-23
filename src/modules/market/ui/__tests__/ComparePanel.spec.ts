// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ref } from 'vue';
import i18n from '@/core/i18n';
import { TRADE_HUBS } from '@/core/capabilities/prices/hubs';
import { useChartSettingsStore } from '@/modules/market/store/ChartSettingsStore';
import ComparePanel from '../analysis/ComparePanel.vue';

const mocks = vi.hoisted(() => ({
  state: undefined as unknown as { value: string },
  universe: vi.fn(),
  orders: vi.fn(),
  history: vi.fn(),
}));

vi.mock('@/core/backend', async (original) => {
  mocks.state = ref('online');
  return {
    ...(await original<typeof import('@/core/backend')>()),
    backendState: mocks.state,
    isBackendOnline: () => mocks.state.value === 'online',
  };
});
vi.mock('@/core/capabilities/prices', async (original) => ({
  ...(await original<typeof import('@/core/capabilities/prices')>()),
  getUniverseOrders: mocks.universe,
  getMarketOrders: mocks.orders,
  getMarketHistory: mocks.history,
}));
vi.mock('@/core/sde', async (original) => ({
  ...(await original<typeof import('@/core/sde')>()),
  getSolarSystem: async () => undefined,
}));

const AT = Date.UTC(2026, 11, 20, 3, 4, 5);
const allRegions = TRADE_HUBS.map((hub) => hub.regionId);
const allOrders = TRADE_HUBS.map((hub, index) => ({
  order_id: index,
  type_id: 34,
  is_buy_order: false,
  price: 100 + index,
  volume_remain: 5,
  location_id: hub.stationId,
}));

const mountPanel = async () => {
  const wrapper = mount(ComparePanel, {
    props: { typeId: 34, itemVolume: 1, latestDate: '2026-12-20' },
    global: { plugins: [i18n], stubs: { CompareChart: true } },
  });
  await flushPromises();
  return wrapper;
};

describe('ComparePanel 加载方式', () => {
  beforeEach(() => {
    i18n.global.locale.value = 'en-US';
    localStorage.clear();
    setActivePinia(createPinia());
    useChartSettingsStore().settings.compare.hubs = TRADE_HUBS.map((hub) => hub.key);
    mocks.state.value = 'online';
    mocks.universe.mockReset().mockResolvedValue({
      orders: allOrders,
      mirroredRegions: allRegions,
      loadedRegions: allRegions,
      oldestFetchedAt: AT,
    });
    mocks.orders.mockReset().mockResolvedValue([]);
    mocks.history.mockReset().mockResolvedValue([]);
  });

  it('后端在线：打开就加载，订单只请求一次，并显示采集时间', async () => {
    const wrapper = await mountPanel();
    expect(mocks.universe).toHaveBeenCalledTimes(1);
    expect(mocks.orders).not.toHaveBeenCalled();
    expect(mocks.history).toHaveBeenCalledTimes(TRADE_HUBS.length);
    expect(wrapper.findAll('.analysis-table')[0].findAll('tbody tr')).toHaveLength(TRADE_HUBS.length);
    expect(wrapper.find('.compare-time').text()).toContain(new Date(AT).toLocaleString('en-US'));
    expect(wrapper.text()).not.toContain('The backend is unavailable');
  });

  it('按钮可以手动刷新', async () => {
    const wrapper = await mountPanel();
    await wrapper.find('.compare-load').trigger('click');
    await flushPromises();
    expect(mocks.universe).toHaveBeenCalledTimes(2);
  });

  it('后端离线：不自动请求并说明原因，点按钮才按星域取', async () => {
    mocks.state.value = 'offline';
    const wrapper = await mountPanel();
    expect(mocks.history).not.toHaveBeenCalled();
    expect(wrapper.text()).toContain('The backend is unavailable');
    await wrapper.find('.compare-load').trigger('click');
    await flushPromises();
    expect(mocks.universe).not.toHaveBeenCalled();
    expect(mocks.orders).toHaveBeenCalledTimes(TRADE_HUBS.length);
    expect(wrapper.find('.compare-time').text()).toContain('Orders fetched at');
  });

  it('探测完成后端上线：自动加载', async () => {
    mocks.state.value = 'checking';
    await mountPanel();
    expect(mocks.universe).not.toHaveBeenCalled();
    mocks.state.value = 'online';
    await flushPromises();
    expect(mocks.universe).toHaveBeenCalledTimes(1);
  });

  it('新勾选一个中心：只补这一个', async () => {
    const { settings } = useChartSettingsStore();
    settings.compare.hubs = ['jita', 'amarr'];
    await mountPanel();
    mocks.history.mockClear();
    settings.compare.hubs = ['jita', 'amarr', 'hek'];
    await flushPromises();
    expect(mocks.history).toHaveBeenCalledTimes(1);
    expect(mocks.history).toHaveBeenCalledWith(10000042, 34);
  });

  it('后端没有覆盖到的中心单独取；失败只影响这一个中心', async () => {
    mocks.universe.mockResolvedValue({
      orders: allOrders,
      mirroredRegions: allRegions,
      loadedRegions: allRegions.filter((region) => region !== 10000042),
      oldestFetchedAt: AT,
    });
    mocks.orders.mockRejectedValue(new Error('boom'));
    const wrapper = await mountPanel();
    expect(mocks.orders).toHaveBeenCalledTimes(1);
    expect(mocks.orders).toHaveBeenCalledWith(10000042, 34);
    expect(wrapper.text()).toContain('hek: boom');
    expect(wrapper.findAll('.analysis-table')[0].findAll('tbody tr')).toHaveLength(TRADE_HUBS.length - 1);
  });
});
