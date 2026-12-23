// @vitest-environment jsdom
import { mount } from '@vue/test-utils';
import { defineComponent, nextTick } from 'vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { serializeProfile } from '@/modules/overview/domain/profile';
import { buildStarter } from '@/modules/overview/domain/starter';
import { useEditor } from '../useEditor';

const NAMES = { all: 'All', ships: 'Ships', pve: 'PvE', travel: 'Travel', mining: 'Mining' };
const KEY = 'overview-editor';

function setup() {
  let editor!: ReturnType<typeof useEditor>;
  const wrapper = mount(
    defineComponent({
      setup() {
        editor = useEditor();
        return () => null;
      },
    }),
  );
  const rename = () => editor.edit((draft) => void (draft.tabs[0]!.name = 'Renamed'));
  return { editor, wrapper, rename };
}

describe('总览编辑器：有没有会丢掉的改动', () => {
  beforeEach(() => {
    const kept = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => kept.get(key) ?? null,
      setItem: (key: string, value: string) => void kept.set(key, value),
    });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('刚打开时没有；改了就有；撤销回原样又没有，重做又有', () => {
    const { editor, rename } = setup();
    expect(editor.unsaved.value).toBe(false);
    editor.open(buildStarter([], NAMES), 'a');
    expect(editor.unsaved.value).toBe(false);
    rename();
    expect(editor.unsaved.value).toBe(true);
    editor.undo();
    expect(editor.unsaved.value).toBe(false);
    editor.redo();
    expect(editor.unsaved.value).toBe(true);
  });

  it('保存或导出之后没有，再改又有', () => {
    const { editor, rename } = setup();
    editor.open(buildStarter([], NAMES), 'a');
    rename();
    editor.settle(editor.profile.value!);
    expect(editor.unsaved.value).toBe(false);
    rename();
    expect(editor.unsaved.value).toBe(true);
  });

  it('刷新页面后仍然记得，旧草稿没有记录时按有处理', async () => {
    vi.useFakeTimers();
    const first = setup();
    first.editor.open(buildStarter([], NAMES), 'a');
    await nextTick();
    first.wrapper.unmount();
    expect(setup().editor.unsaved.value).toBe(false);

    const second = setup();
    second.rename();
    await nextTick();
    second.wrapper.unmount();
    expect(setup().editor.unsaved.value).toBe(true);

    const yaml = serializeProfile(buildStarter([], NAMES));
    localStorage.setItem(KEY, JSON.stringify({ name: 'old', yaml }));
    expect(setup().editor.unsaved.value).toBe(true);
  });
});
