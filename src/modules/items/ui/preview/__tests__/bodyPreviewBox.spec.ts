// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils';
import { ref } from 'vue';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { BodyLook } from '../body/bodyApi';
import BodyPreviewBox from '../body/BodyPreviewBox.vue';

const { loadBody, state } = vi.hoisted(() => ({
  loadBody: vi.fn(),
  state: { available: undefined as unknown as { value: boolean } },
}));
vi.mock('../body/bodyApi', () => ({ loadBody }));
vi.mock('../body/BodyScene', () => ({ draws: () => true }));
vi.mock('@/core/backend/models', () => ({ modelsAvailable: () => state.available.value }));

const open = (look: BodyLook = { recipe: 1 }) =>
  mount(BodyPreviewBox, {
    props: { name: 'X', look },
    global: {
      mocks: { $t: (key: string) => key },
      stubs: {
        NButton: { template: '<button><slot /></button>' },
        BodyPreview: { props: ['data'], template: '<i />' },
      },
    },
  });
const signalOf = (call: number) => loadBody.mock.calls[call]![2] as AbortSignal;

describe('星系内地图里的天体预览', () => {
  beforeEach(() => {
    state.available = ref(true);
    loadBody.mockReset().mockResolvedValue({});
  });

  it('选中就开始下载，点开时用同一份', async () => {
    const box = open();
    await vi.waitFor(() => expect(loadBody).toHaveBeenCalledTimes(1));
    await box.get('[data-test="body-open"]').trigger('click');
    const preview = box.getComponent('i') as unknown as {
      props: (name: string) => () => Promise<unknown>;
    };
    await preview.props('data')();
    expect(loadBody).toHaveBeenCalledTimes(1);
  });

  it('换一颗就停掉上一颗的，关掉面板也停', async () => {
    const box = open();
    await vi.waitFor(() => expect(loadBody).toHaveBeenCalledTimes(1));
    await box.setProps({ look: { recipe: 2 } });
    await vi.waitFor(() => expect(loadBody).toHaveBeenCalledTimes(2));
    expect(signalOf(0).aborted).toBe(true);
    expect(signalOf(1).aborted).toBe(false);
    box.unmount();
    expect(signalOf(1).aborted).toBe(true);
  });

  it('3D 预览没开时不下载也不显示；后端探测完再开始', async () => {
    state.available.value = false;
    const box = open();
    await flushPromises();
    expect(loadBody).not.toHaveBeenCalled();
    expect(box.find('button').exists()).toBe(false);
    state.available.value = true;
    await vi.waitFor(() => expect(loadBody).toHaveBeenCalledTimes(1));
    expect(box.find('button').exists()).toBe(true);
  });
});
