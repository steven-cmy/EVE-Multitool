// @vitest-environment jsdom
import { flushPromises } from '@vue/test-utils';
import { effectScope, ref } from 'vue';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { contractKey, getContractPrices } from '@/core/backend/contracts';
import { hasLpOffers } from '@/core/backend/loyalty';
import { useBlueprintView } from '../useBlueprintKinds';

vi.mock('@/core/backend/contracts', async (original) => ({
  ...(await original<typeof import('@/core/backend/contracts')>()),
  getContractPrices: vi.fn(async () => new Map()),
}));
vi.mock('@/core/backend/loyalty', () => ({ hasLpOffers: vi.fn(async () => false) }));
vi.mock('@/core/sde', async (original) => ({
  ...(await original<typeof import('@/core/sde')>()),
  loadVariationIndex: async () => ({
    blueprints: new Map([
      [691, { productID: 587, flags: 3, published: true }], // T1
      [11372, { productID: 11371, flags: 6, published: true }], // T2
      [17813, { productID: 17812, flags: 2, published: true }], // 势力
      [46157, { productID: 1, flags: 1, published: true }], // 反应公式
    ]),
  }),
}));

const scope = effectScope();
afterEach(() => vi.clearAllMocks());

const open = async (id: number) => {
  const typeID = ref<number | undefined>(id);
  const view = scope.run(() => useBlueprintView(typeID))!;
  await flushPromises();
  return { typeID, view };
};

describe('原版 / 拷贝切换', () => {
  it('不是蓝图、只有原版的反应公式都不显示切换', async () => {
    const plain = await open(34);
    expect(plain.view.kind.value).toBeUndefined();
    expect(plain.view.canSwitch.value).toBe(false);
    expect((await open(46157)).view.canSwitch.value).toBe(false);
  });

  it('没查到原版的 T2 默认看拷贝；SDE 已经确认的不问后端', async () => {
    expect((await open(11372)).view.kind.value).toBe('bpc');
    vi.clearAllMocks();
    expect((await open(691)).view.kind.value).toBe('bp');
    expect(getContractPrices).not.toHaveBeenCalled();
    expect(hasLpOffers).not.toHaveBeenCalled();
  });

  it('公开合同里有拷贝时标出拷贝', async () => {
    const key = contractKey({ typeId: 17813, copy: true });
    vi.mocked(getContractPrices).mockResolvedValueOnce(new Map([[key, {} as never]]));
    const { view } = await open(17813);
    expect(view.kinds.value).toEqual({ bp: false, bpc: true });
    expect(view.kind.value).toBe('bpc');
  });

  it('选了拷贝，换到别的蓝图时沿用；在某个蓝图上亲手选的一律照办', async () => {
    const { typeID, view } = await open(691);
    view.choose('bpc');
    expect(view.kind.value).toBe('bpc');
    typeID.value = 11372;
    await flushPromises();
    expect(view.kind.value).toBe('bpc');
    view.choose('bp');
    expect(view.kind.value).toBe('bp');
  });
});
