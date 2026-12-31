// @vitest-environment jsdom
import { mount } from '@vue/test-utils';
import { createMemoryHistory, createRouter } from 'vue-router';
import { describe, expect, it } from 'vitest';
import TraitList from '../TraitList.vue';

const router = createRouter({
  history: createMemoryHistory(),
  routes: [{ path: '/type/:typeid', name: 'types-showinfo', component: { template: '<div />' } }],
});

const render = () =>
  mount(TraitList, {
    props: {
      groups: [
        {
          key: 'role',
          title: 'Role Bonus:',
          rows: [
            { key: 'a', value: '50%', html: 'bonus to <a href=showinfo:11269>Armor Plate</a>' },
            { key: 'b', html: 'Can fit a probe launcher' },
          ],
        },
      ],
    },
    global: { plugins: [router] },
  });

describe('TraitList', () => {
  it('按分组列出数值和说明，装备名仍是链接', () => {
    const wrapper = render();
    expect(wrapper.find('.trait-title').text()).toBe('Role Bonus:');
    expect(wrapper.findAll('.trait-row')).toHaveLength(2);
    expect(wrapper.find('.trait-value').text()).toBe('50%');
    expect(wrapper.find('.trait-text a').attributes('href')).toBe('/type/11269');
  });

  it('没有数值的行保留数值列的位置', () => {
    const row = render().findAll('.trait-row')[1]!;
    expect(row.find('.trait-value').text()).toBe('');
    expect(row.find('.trait-text').text()).toBe('Can fit a probe launcher');
  });
});
