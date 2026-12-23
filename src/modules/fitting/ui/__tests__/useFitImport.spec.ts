// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { effectScope, ref } from 'vue';
import { encodeEft } from '@/shared/fit/fit';

const importFit = vi.fn();
vi.mock('@/modules/fitting/domain/engine/client', () => ({
  getEngineClient: () => ({ importFit }),
}));

const { useFitImport } = await import('../useFitImport');

const text = '[Rifter, 损失]\n\nDamage Control II\n';

const setup = (tabFull: boolean) => {
  const route = { query: { eft: encodeEft(text) }, hash: '' };
  const router = { replace: vi.fn() };
  const flash = vi.fn();
  const newTab = vi.fn(() => !tabFull);
  const deps = {
    route,
    router,
    flash,
    newTab,
    skillStore: { skills: {} },
    i18n: { t: (key: string) => key },
    tabs: ref([{}]),
    activeTab: ref({}),
    fit: ref({ ship: { type_id: 0 }, items: [{}] }),
    shipDogma: ref(),
    shipCapacity: ref(0),
    isStructureType: () => false,
    closeBay: () => undefined,
    clone: (value: unknown) => value,
  };
  const api = effectScope().run(() => useFitImport(deps as never))!;
  return { api, router, flash, newTab };
};

describe('?eft= 导入', () => {
  beforeEach(() => {
    importFit.mockReset().mockResolvedValue({ fit: { ship: { type_id: 587 }, items: [] }, skipped: [] });
    window.history.replaceState({}, '', `/fitting?eft=${encodeEft(text)}`);
  });

  it('按 EFT 导入到新标签页，成功后从地址栏去掉参数', async () => {
    const { api, router, newTab } = setup(false);
    await api.importFromQuery();
    expect(importFit).toHaveBeenCalledWith('eft', text, {});
    expect(newTab).toHaveBeenCalledWith(expect.objectContaining({ name: '损失' }));
    expect(router.replace).toHaveBeenCalledWith({ query: {}, hash: '' });
  });

  it('标签页开满时保留参数', async () => {
    const { api, router, flash } = setup(true);
    await api.importFromQuery();
    expect(flash).toHaveBeenCalledWith('fitting.window.maxTabs');
    expect(router.replace).not.toHaveBeenCalled();
  });
});
