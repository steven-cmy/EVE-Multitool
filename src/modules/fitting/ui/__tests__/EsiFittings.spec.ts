// @vitest-environment jsdom
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { reactive } from 'vue';
import type { Fit } from '@eveshipfit/dogma-engine';
import { EsiRequestError } from '@/core/esi/authed';
import { SCOPE_FITTINGS_READ, SCOPE_FITTINGS_WRITE } from '@/core/esi/scopes';
import i18n from '@/core/i18n';
import EsiFittings from '../EsiFittings.vue';

const api = vi.hoisted(() => ({
  listFittings: vi.fn(),
  createFitting: vi.fn(),
  deleteFitting: vi.fn(),
  replaceFitting: vi.fn(),
}));
vi.mock('@/core/esi/fittings', async (original) => ({
  ...(await original<typeof import('@/core/esi/fittings')>()),
  ...api,
}));
vi.mock('@/modules/fitting/ui/loadExportDetails', async () => {
  const { NO_EXPORT_DETAILS } = await import('@/modules/fitting/domain/exportDetails');
  return { loadExportDetails: async () => NO_EXPORT_DETAILS };
});
const tokens = reactive({
  activeId: 7 as number | null,
  characters: [] as { id: number; name: string; scopes: string[]; needsLogin: boolean }[],
});
vi.mock('@/core/sso/TokenStore', () => ({ useTokenStore: () => tokens }));

const fit = {
  ship: { type_id: 587 },
  items: [{ type_id: 484, slot: { type: 'high', index: 0 }, state: 'active' }],
} as unknown as Fit;
const old = { fitting_id: 1, name: 'old', description: 'note', ship_type_id: 587, items: [] };
const link = { characterId: 7, fittingId: 1, name: 'old', description: 'note' };

const open = async (props: Record<string, unknown> = {}) => {
  const openFitting = vi.fn(async () => true);
  const wrapper = mount(EsiFittings, {
    props: { show: true, fit, name: 'mine', tabId: 't1', typeName: String, openFitting, ...props },
    global: {
      plugins: [i18n],
      stubs: {
        NModal: { template: '<div><slot /></div>' },
        RouterLink: { props: ['to'], template: '<a :data-scope="to.query?.scope"><slot /></a>' },
        SSOLogin: { props: ['scope'], template: '<i class="login" :data-scope="scope" />' },
        TypeImage: true,
        TypeLabel: true,
      },
    },
  });
  await flushPromises();
  return { wrapper, openFitting };
};
const click = async (wrapper: Awaited<ReturnType<typeof open>>['wrapper'], selector: string) => {
  await wrapper.get(selector).trigger('click');
  await flushPromises();
};

enableAutoUnmount(afterEach);
beforeEach(() => {
  for (const mock of Object.values(api)) mock.mockReset();
  api.listFittings.mockResolvedValue([old]);
  tokens.activeId = 7;
  tokens.characters = [
    { id: 7, name: 'Pilot', scopes: [SCOPE_FITTINGS_READ, SCOPE_FITTINGS_WRITE], needsLogin: false },
  ];
});

describe('EsiFittings', () => {
  it('未登录：只给登录入口，不请求', async () => {
    tokens.characters = [];
    const { wrapper } = await open();
    expect(wrapper.get('.login').attributes('data-scope')).toContain(SCOPE_FITTINGS_READ);
    expect(api.listFittings).not.toHaveBeenCalled();
  });

  it('缺权限：读和写分别提示授权，带上已有权限', async () => {
    tokens.characters[0]!.scopes = ['esi-skills.read_skills.v1'];
    const { wrapper } = await open();
    expect(wrapper.get('.ef-grant-read').attributes('data-scope')).toBe(
      `esi-skills.read_skills.v1 ${SCOPE_FITTINGS_READ}`,
    );
    expect(wrapper.get('.ef-grant-write').attributes('data-scope')).toContain(SCOPE_FITTINGS_WRITE);
    expect(wrapper.find('.ef-save-new').exists()).toBe(false);
    expect(api.listFittings).not.toHaveBeenCalled();
  });

  it('打开：交给装配页，成功后关闭', async () => {
    const { wrapper, openFitting } = await open();
    await click(wrapper, '.ef-open');
    expect(openFitting).toHaveBeenCalledWith(old, 7);
    expect(wrapper.emitted('update:show')).toEqual([[false]]);
  });

  it('不是从这个角色打开的装配只能另存为新装配', async () => {
    api.createFitting.mockImplementation(async (_id, body) => ({ ...body, fitting_id: 2 }));
    const { wrapper } = await open();
    expect(wrapper.find('.ef-overwrite').exists()).toBe(false);
    await click(wrapper, '.ef-save-new');
    expect(api.createFitting).toHaveBeenCalledWith(7, expect.objectContaining({ name: 'mine' }));
    expect(api.replaceFitting).not.toHaveBeenCalled();
    expect(wrapper.emitted('saved')).toEqual([
      ['t1', { characterId: 7, fittingId: 2, name: 'mine', description: '' }],
    ]);
    expect(wrapper.findAll('.ef-row')).toHaveLength(2);
  });

  it('覆盖要再确认一次；旧的没删掉时说明两份都在', async () => {
    api.replaceFitting.mockImplementation(async (_id, _old, body) => ({
      created: { ...body, fitting_id: 2 },
      deleteError: new EsiRequestError('rateLimited', 'x', { retryAfterSeconds: 9 }),
    }));
    const { wrapper } = await open({ link });
    await click(wrapper, '.ef-overwrite');
    expect(api.replaceFitting).not.toHaveBeenCalled();
    await click(wrapper, '.ef-overwrite-confirm');
    expect(api.replaceFitting).toHaveBeenCalledWith(
      7,
      1,
      expect.objectContaining({ name: 'mine', description: 'note' }),
    );
    expect(wrapper.get('.ef-message').classes()).toContain('is-error');
    expect(wrapper.get('.ef-message').text()).toContain('9');
    expect(wrapper.findAll('.ef-row')).toHaveLength(2);
    expect(wrapper.emitted('saved')).toHaveLength(1);
  });

  it('保存结果未知时不改列表，也不记为已保存', async () => {
    api.createFitting.mockRejectedValue(new EsiRequestError('server', 'x', { status: 502 }));
    const { wrapper } = await open();
    await click(wrapper, '.ef-save-new');
    expect(wrapper.get('.ef-message').text()).toBe(i18n.global.t('fitting.character.unknown'));
    expect(wrapper.emitted('saved')).toBeUndefined();
    expect(wrapper.findAll('.ef-row')).toHaveLength(1);
  });

  it('名称超长时不发请求', async () => {
    const { wrapper } = await open({ name: 'x'.repeat(51) });
    await click(wrapper, '.ef-save-new');
    expect(api.createFitting).not.toHaveBeenCalled();
    expect(wrapper.find('.ef-message.is-error').exists()).toBe(true);
  });

  it('删除要再确认一次', async () => {
    api.deleteFitting.mockResolvedValue(undefined);
    const { wrapper } = await open();
    await click(wrapper, '.ef-remove');
    expect(api.deleteFitting).not.toHaveBeenCalled();
    await click(wrapper, '.ef-remove-confirm');
    expect(api.deleteFitting).toHaveBeenCalledWith(7, 1);
    expect(wrapper.emitted('removed')).toEqual([[7, old]]);
    expect(wrapper.findAll('.ef-row')).toHaveLength(0);
  });
});
