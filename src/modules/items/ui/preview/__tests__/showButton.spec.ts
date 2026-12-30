// @vitest-environment jsdom
import { mount } from '@vue/test-utils';
import { describe, expect, it, vi } from 'vitest';
import type { ShowKind } from '../../../../../../scripts/model-preview/shows.mjs';
import { showOf } from '../../..';
import type { ShowState } from '../simple/MapShows';
import ShowButton from '../ShowButton.vue';

const { available } = vi.hoisted(() => ({ available: { value: true } }));
vi.mock('@/core/backend/models', async (original) => ({
  ...(await original<typeof import('@/core/backend/models')>()),
  modelsAvailable: () => available.value,
}));

const show = (kind: ShowKind, state?: ShowState) =>
  mount(ShowButton, {
    props: { kind, state },
    global: {
      mocks: { $t: (key: string) => key.split('.').pop() },
      stubs: { NButton: { template: '<button><slot /></button>' } },
    },
  });

describe('放特效的按钮', () => {
  it.each([
    ['cloud', undefined, 'cloud', false],
    ['cloud', 'loading', 'loading', true],
    ['cloud', 'on', 'hide', false],
    ['fireworks', undefined, 'fireworks', false],
    ['fireworks', 'on', 'playing', true],
    ['fireworks', 'failed', 'fireworks', false],
  ] as const)('%s %s：写 %s', async (kind, state, text, busy) => {
    const button = show(kind, state).get('button');
    expect(button.text()).toBe(text);
    expect(
      button.attributes('disabled') !== undefined && button.attributes('disabled') !== 'false',
    ).toBe(busy);
  });

  it('没下成时写原因，按了通知外面', async () => {
    const box = show('fireworks', 'failed');
    expect(box.get('[role="alert"]').text()).toBe('failed');
    await box.get('button').trigger('click');
    expect(box.emitted('press')).toHaveLength(1);
  });

  it('3D 预览没开时没有按钮', () => {
    available.value = false;
    expect(show('cloud').find('button').exists()).toBe(false);
    available.value = true;
  });

  it('只有那一座星门和 Jita 4-4 有', () => {
    expect(showOf({ id: 50000302, typeID: 3876 })).toBe('cloud');
    expect(showOf({ id: 50000303, typeID: 3876 })).toBeUndefined();
    expect(showOf({ id: 60003760, typeID: 52678 })).toBe('fireworks');
  });
});
