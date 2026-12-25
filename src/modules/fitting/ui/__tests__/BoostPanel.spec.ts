// @vitest-environment jsdom
import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import { createMemoryHistory, createRouter } from 'vue-router';
import type { Fit } from '@eveshipfit/dogma-engine';
import i18n from '@/core/i18n';
import type { Boost } from '@/modules/fitting/domain/scenario';
import BoostPanel from '../BoostPanel.vue';

const DAMNATION = 22474;
const booster: Fit = { ship: { type_id: DAMNATION }, items: [] };

const router = createRouter({
  history: createMemoryHistory(),
  routes: [{ path: '/type/:typeid', name: 'types-showinfo', component: { template: '<div />' } }],
});

const open = (boosts: Boost[], newer?: Fit) =>
  mount(BoostPanel, {
    props: {
      boosts,
      sources: [
        { key: 'saved:a', name: 'Links', shipTypeID: DAMNATION, fit: booster, savedId: 'a' },
      ],
      typeName: (id: number) => `type ${id}`,
      newerFit: () => newer,
    },
    global: { plugins: [i18n, router], stubs: { Select: true, TypeImage: true } },
  });

const last = (wrapper: ReturnType<typeof open>): Boost[] => {
  const calls = wrapper.emitted<[Boost[]]>('update')!;
  return calls[calls.length - 1]![0];
};
/** 面板最后两个下拉框：添加标准加成、添加装配 */
const pickers = (wrapper: ReturnType<typeof open>) =>
  wrapper.findAllComponents({ name: 'Select' }).slice(-2);

describe('指挥加成面板', () => {
  it('新加的标准加成沿用上一条的设置', () => {
    const wrapper = open([{ kind: 'links', link: 'shield_all', strength: 5, mindlink: false }]);
    pickers(wrapper)[0]!.vm.$emit('update:value', 'armor_all');
    expect(last(wrapper)[1]).toEqual({
      kind: 'links',
      link: 'armor_all',
      strength: 5,
      mindlink: false,
    });
  });

  it('选装配时存一份副本，不带它自己的附加条件', () => {
    const wrapper = open([]);
    pickers(wrapper)[1]!.vm.$emit('update:value', 'saved:a');
    const [added] = last(wrapper);
    expect(added).toEqual({ kind: 'fit', name: 'Links', fit: booster, skills: 'all5', savedId: 'a' });
    expect(added!.kind === 'fit' && added!.fit).not.toBe(booster);
  });

  it('可以移除；原装配改过时才能更新', async () => {
    const boost: Boost = { kind: 'fit', name: 'Links', fit: booster, skills: 'all5', savedId: 'a' };
    const wrapper = open([boost]);
    expect(wrapper.findAll('button')).toHaveLength(1);
    await wrapper.find('.boost-remove').trigger('click');
    expect(last(wrapper)).toEqual([]);

    const changed: Fit = { ...booster, items: [] };
    const outdated = open([boost], changed);
    await outdated.findAll('button')[0]!.trigger('click');
    expect(last(outdated)[0]).toMatchObject({ fit: changed });
  });
});
