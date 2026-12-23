// @vitest-environment jsdom
import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import { SCOPE_FITTINGS_READ } from '@/core/esi/scopes';
import i18n from '@/core/i18n';
import EsiFitList from '../EsiFitList.vue';
import type { EsiFitSection } from '../useFitEsi';

const fitting = (fitting_id: number, name: string, ship_type_id: number) => ({
  fitting_id,
  name,
  description: '',
  ship_type_id,
  items: [],
});
const section = (patch: Partial<EsiFitSection> = {}): EsiFitSection => ({
  id: 7,
  name: 'Pilot',
  scopes: ['a'],
  needsLogin: false,
  canRead: true,
  canWrite: true,
  loading: false,
  list: [fitting(1, 'Brawl', 587), fitting(2, 'Kite', 587), fitting(3, 'Drones', 645)],
  ...patch,
});
const open = (sections: EsiFitSection[], props: Record<string, unknown> = {}) =>
  mount(EsiFitList, {
    props: { sections, busy: false, typeName: (id: number) => `Ship ${id}`, ...props },
    global: {
      plugins: [i18n],
      stubs: {
        RouterLink: { props: ['to'], template: '<a :data-scope="to.query.scope"><slot /></a>' },
        SSOLogin: { template: '<i class="login" />' },
        TypeImage: true,
      },
    },
  });
const texts = (wrapper: ReturnType<typeof open>, selector: string) =>
  wrapper.findAll(`${selector} .ef-name`).map((node) => node.text());

describe('EsiFitList', () => {
  it('按角色和舰船分组，展开舰船后点装配就打开', async () => {
    const wrapper = open([section(), section({ id: 8, name: 'Alt', list: [] })]);
    expect(texts(wrapper, '.is-character')).toEqual(['Pilot', 'Alt']);
    expect(texts(wrapper, '.is-ship')).toEqual(['Ship 587', 'Ship 645']);
    expect(wrapper.find('.ef-open').exists()).toBe(false);
    await wrapper.get('.is-ship').trigger('click');
    expect(texts(wrapper, '.ef-open')).toEqual(['Brawl', 'Kite']);
    await wrapper.findAll('.ef-open')[1]!.trigger('click');
    expect(wrapper.emitted('open')).toEqual([[7, expect.objectContaining({ fitting_id: 2 })]]);
    await wrapper.get('.ef-remove').trigger('click');
    expect(wrapper.emitted('remove')).toEqual([[7, 1, 'Brawl']]);
  });

  it('当前装配所在的舰船自动展开并标出', () => {
    const link = { characterId: 7, fittingId: 3, name: 'Drones', description: '' };
    const wrapper = open([section()], { link });
    expect(texts(wrapper, '.ef-open.is-active')).toEqual(['Drones']);
  });

  it('搜索匹配装配名或舰船名并展开；没有匹配时整块不显示', async () => {
    const wrapper = open([section()], { query: 'kite' });
    expect(texts(wrapper, '.ef-open')).toEqual(['Kite']);
    await wrapper.setProps({ query: '645' });
    expect(texts(wrapper, '.ef-open')).toEqual(['Drones']);
    await wrapper.setProps({ query: 'none' });
    expect(wrapper.find('.ef').exists()).toBe(false);
  });

  it('未登录给登录入口；缺读权限给授权入口并带上已有权限；没有写权限不能删除', async () => {
    expect(open([]).find('.login').exists()).toBe(true);
    const locked = open([section({ canRead: false, canWrite: false, list: undefined })]);
    expect(locked.get('.ef-grant-read').attributes('data-scope')).toBe(`a ${SCOPE_FITTINGS_READ}`);
    const readOnly = open([section({ canWrite: false })], { query: 'kite' });
    expect(readOnly.find('.ef-remove').exists()).toBe(false);
  });
});
