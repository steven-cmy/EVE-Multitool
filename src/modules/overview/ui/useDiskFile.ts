import { computed, ref, shallowRef, type ComputedRef, type Ref } from 'vue';
import { serializeProfile, type OverviewProfile } from '@/modules/overview/domain/profile';

type OpenPicker = (options: object) => Promise<FileSystemFileHandle[]>;

const openPicker = (): OpenPicker | undefined =>
  typeof window === 'undefined'
    ? undefined
    : (window as unknown as { showOpenFilePicker?: OpenPicker }).showOpenFilePicker;

/** Chrome / Edge 能把改动写回选中的文件；其他浏览器只能下载 */
export const canSaveInPlace = (): boolean => typeof openPicker() === 'function';

export interface DiskFile {
  /** 正在编辑的磁盘文件名；没有就只能导出 */
  name: ComputedRef<string | undefined>;
  dirty: ComputedRef<boolean>;
  pick: () => Promise<FileSystemFileHandle | undefined>;
  bind: (handle: FileSystemFileHandle | undefined, text?: string) => void;
  save: (force?: boolean) => Promise<SaveResult>;
}
/** changed：打开之后文件被别的程序改过（比如在游戏里又导出了一次），没有写入 */
export type SaveResult = 'saved' | 'changed' | 'denied' | 'failed';

/** 当前配置对应的磁盘文件。句柄只在本次打开页面期间有效，刷新后要重新打开文件 */
export function useDiskFile(profile: Ref<OverviewProfile | undefined>): DiskFile {
  const handle = shallowRef<FileSystemFileHandle>();
  /** 上次读到或写入的内容，用来发现文件在外面被改过 */
  let known = '';
  const saved = shallowRef<OverviewProfile>();
  const saving = ref(false);

  async function pick() {
    try {
      const [picked] = await openPicker()!({
        startIn: 'documents',
        types: [{ description: 'YAML', accept: { 'text/yaml': ['.yaml', '.yml'] } }],
      });
      return picked;
    } catch (error) {
      // 用户取消了选择
      if ((error as DOMException).name === 'AbortError') return undefined;
      throw error;
    }
  }

  function bind(next: FileSystemFileHandle | undefined, text = '') {
    handle.value = next;
    known = text;
    saved.value = profile.value;
  }

  async function save(force = false): Promise<SaveResult> {
    const target = handle.value;
    const current = profile.value;
    if (!target || !current || saving.value) return 'failed';
    saving.value = true;
    try {
      // 先要写入权限：必须在点击之后马上请求，否则浏览器会拒绝
      const writable = await target.createWritable();
      try {
        if (!force && (await (await target.getFile()).text()) !== known) {
          await writable.abort();
          return 'changed';
        }
        const text = serializeProfile(current);
        await writable.write(text);
        // close 时才整体替换原文件，中途出错原文件不受影响
        await writable.close();
        known = text;
        saved.value = current;
        return 'saved';
      } catch (error) {
        await writable.abort().catch(() => undefined);
        throw error;
      }
    } catch (error) {
      console.warn('[overview] could not save the file:', error);
      return (error as DOMException).name === 'NotAllowedError' ? 'denied' : 'failed';
    } finally {
      saving.value = false;
    }
  }

  return {
    name: computed(() => handle.value?.name),
    dirty: computed(() => profile.value !== saved.value),
    pick,
    bind,
    save,
  };
}
