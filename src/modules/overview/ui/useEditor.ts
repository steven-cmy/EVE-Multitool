import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import {
  parseProfile,
  serializeProfile,
  type OverviewProfile,
} from '@/modules/overview/domain/profile';
import { isTextEditingTarget } from '@/shared/ui/pasteShortcut';

const STORAGE_KEY = 'overview-editor';
const HISTORY_LIMIT = 60;
/** 连续改同一处（打字、拖颜色）在这段时间内只算一步撤销 */
const MERGE_MS = 900;

interface Stored {
  name: string;
  yaml: string;
}

/** 当前编辑的配置：每次修改都先复制一份再改，旧的留给撤销；自动存在浏览器里 */
export function useEditor() {
  const profile = shallowRef<OverviewProfile>();
  const fileName = ref('overview');
  const past = shallowRef<OverviewProfile[]>([]);
  const future = shallowRef<OverviewProfile[]>([]);
  let lastKey = '';
  let lastAt = 0;

  function open(next: OverviewProfile, name: string) {
    profile.value = next;
    fileName.value = name;
    past.value = [];
    future.value = [];
    lastKey = '';
  }

  function openText(text: string, name: string) {
    open(parseProfile(text), name);
  }

  /** `key` 相同的连续修改合并成一步 */
  function edit(change: (draft: OverviewProfile) => void, key = '') {
    const current = profile.value;
    if (!current) return;
    const draft = structuredClone(current);
    change(draft);
    const now = Date.now();
    const merge = key !== '' && key === lastKey && now - lastAt < MERGE_MS;
    if (!merge) past.value = [...past.value.slice(1 - HISTORY_LIMIT), current];
    future.value = [];
    lastKey = key;
    lastAt = now;
    profile.value = draft;
  }

  function step(from: typeof past, to: typeof past) {
    const target = from.value[from.value.length - 1];
    if (!target || !profile.value) return;
    from.value = from.value.slice(0, -1);
    to.value = [...to.value, profile.value];
    profile.value = target;
    lastKey = '';
  }
  const undo = () => step(past, future);
  const redo = () => step(future, past);

  const onKeydown = (event: KeyboardEvent) => {
    if (!(event.ctrlKey || event.metaKey) || event.altKey || isTextEditingTarget(event.target))
      return;
    const key = event.key.toLowerCase();
    if (key === 'z' && !event.shiftKey) undo();
    else if (key === 'y' || (key === 'z' && event.shiftKey)) redo();
    else return;
    event.preventDefault();
  };

  let timer: ReturnType<typeof setTimeout> | undefined;
  const save = () => {
    clearTimeout(timer);
    timer = undefined;
    if (!profile.value) return;
    try {
      const stored: Stored = { name: fileName.value, yaml: serializeProfile(profile.value) };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(stored));
    } catch (error) {
      console.warn('[overview] could not save the draft:', error);
    }
  };
  const flush = () => {
    if (timer !== undefined) save();
  };

  onMounted(() => {
    window.addEventListener('keydown', onKeydown);
    window.addEventListener('pagehide', flush);
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const stored = JSON.parse(raw) as Stored;
      openText(stored.yaml, stored.name);
    } catch (error) {
      console.warn('[overview] could not restore the draft:', error);
    }
  });
  onBeforeUnmount(() => {
    window.removeEventListener('keydown', onKeydown);
    window.removeEventListener('pagehide', flush);
    flush();
  });

  watch([profile, fileName], () => {
    clearTimeout(timer);
    timer = setTimeout(save, 500);
  });

  return {
    profile,
    fileName,
    open,
    openText,
    edit,
    undo,
    redo,
    canUndo: computed(() => past.value.length > 0),
    canRedo: computed(() => future.value.length > 0),
  };
}

export type Edit = ReturnType<typeof useEditor>['edit'];
