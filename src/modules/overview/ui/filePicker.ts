type OpenPicker = (options: object) => Promise<FileSystemFileHandle[]>;

const openPicker = (): OpenPicker | undefined =>
  typeof window === 'undefined'
    ? undefined
    : (window as unknown as { showOpenFilePicker?: OpenPicker }).showOpenFilePicker;

/** Chrome / Edge 能把改动写回选中的文件；其他浏览器只能读取和下载 */
export const canSaveInPlace = (): boolean => typeof openPicker() === 'function';

/**
 * 选一个之后可以写回的文件。返回 undefined 表示没选成：用户取消，
 * 或者文件在浏览器禁止的文件夹里（浏览器自己弹窗说明，对网页来说和取消没有区别）。
 */
export async function pickFile(options: object): Promise<FileSystemFileHandle | undefined> {
  try {
    const [picked] = await openPicker()!(options);
    return picked;
  } catch (error) {
    if ((error as DOMException).name === 'AbortError') return undefined;
    throw error;
  }
}
