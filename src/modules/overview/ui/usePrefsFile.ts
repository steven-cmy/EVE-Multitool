import { computed, ref, shallowRef, type Ref } from 'vue';
import {
  bytesToText,
  looksLikePrefs,
  readShipText,
  textToBytes,
  writeShipText,
} from '@/modules/overview/domain/prefs';
import { pickFile } from './filePicker';

const MAX_BYTES = 1_000_000;

/**
 * linked：已选中文件，开关和它同步；saved：刚写入；
 * notOpened / wrong / failed：没选成、选错文件、写不进去，这时开关只影响预览
 */
export type PrefsStatus = 'none' | 'linked' | 'saved' | 'notOpened' | 'wrong' | 'failed';

const readText = async (handle: FileSystemFileHandle): Promise<string> => {
  const file = await handle.getFile();
  return file.size > MAX_BYTES ? '' : bytesToText(new Uint8Array(await file.arrayBuffer()));
};

/** 用户选中的 prefs.ini：选中时按文件设置开关，之后每次切换都写回那一行 */
export function usePrefsFile(on: Ref<boolean>) {
  const handle = shallowRef<FileSystemFileHandle>();
  const status = ref<PrefsStatus>('none');
  /** 连续切换时一次只写一个 */
  let queue: Promise<void> = Promise.resolve();

  async function link(next: FileSystemFileHandle | undefined) {
    if (!next) {
      if (!handle.value) status.value = 'notOpened';
      return;
    }
    try {
      const text = await readText(next);
      if (!looksLikePrefs(text)) {
        if (!handle.value) status.value = 'wrong';
        return;
      }
      handle.value = next;
      on.value = readShipText(text);
      status.value = 'linked';
    } catch (error) {
      console.warn('[overview] could not read prefs.ini:', error);
      unlink('failed');
    }
  }

  async function pick() {
    try {
      await link(
        await pickFile({
          types: [{ description: 'prefs.ini', accept: { 'text/plain': ['.ini'] } }],
        }),
      );
    } catch (error) {
      console.warn('[overview] file picker failed:', error);
      unlink('failed');
    }
  }

  function unlink(next: PrefsStatus = 'none') {
    handle.value = undefined;
    status.value = next;
  }

  async function write(target: FileSystemFileHandle, value: boolean) {
    // 前一次写入已经失败或解除了关联
    if (handle.value !== target) return;
    try {
      const writable = await target.createWritable();
      try {
        // 每次都重新读，只改这一行，不会盖掉客户端刚写的其他设置
        const text = await readText(target);
        if (!looksLikePrefs(text)) throw new Error('not a prefs.ini any more');
        await writable.write(textToBytes(writeShipText(text, value)));
        await writable.close();
      } catch (error) {
        await writable.abort().catch(() => undefined);
        throw error;
      }
      if (handle.value === target) status.value = 'saved';
    } catch (error) {
      console.warn('[overview] could not write prefs.ini:', error);
      if (handle.value === target) unlink('failed');
    }
  }

  function set(value: boolean): Promise<void> {
    on.value = value;
    const target = handle.value;
    if (target) queue = queue.then(() => write(target, value));
    return queue;
  }

  return { linked: computed(() => handle.value !== undefined), status, pick, link, unlink, set };
}
