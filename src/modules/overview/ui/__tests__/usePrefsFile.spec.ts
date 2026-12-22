import { ref } from 'vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bytesToText, SHIP_TEXT_LINE, textToBytes } from '@/modules/overview/domain/prefs';
import { usePrefsFile } from '../usePrefsFile';

const PREFS = 'clusterMode=LIVE\r\nname=\xff\xe4\r\nport=1\r\n';

function fakePrefs(content: string) {
  const file = { content, denied: false };
  const handle = {
    name: 'prefs.ini',
    getFile: async () => {
      const bytes = textToBytes(file.content);
      return { size: bytes.length, arrayBuffer: async () => bytes.buffer };
    },
    createWritable: async () => {
      if (file.denied) throw new DOMException('no', 'NotAllowedError');
      let draft = '';
      return {
        write: async (bytes: Uint8Array) => void (draft += bytesToText(bytes)),
        close: async () => void (file.content = draft),
        abort: async () => undefined,
      };
    },
  } as unknown as FileSystemFileHandle;
  return { file, handle };
}

describe('开关和选中的 prefs.ini 同步', () => {
  beforeEach(() => void vi.spyOn(console, 'warn').mockImplementation(() => undefined));
  afterEach(() => vi.restoreAllMocks());

  it('选中时按文件设置开关，切换时直接写回，其余内容不变', async () => {
    const on = ref(false);
    const prefs = usePrefsFile(on);
    const { file, handle } = fakePrefs(`${PREFS}${SHIP_TEXT_LINE}\r\n`);
    await prefs.link(handle);
    expect(on.value).toBe(true);
    await prefs.set(false);
    expect(file.content).toBe(PREFS);
    expect(prefs.status.value).toBe('saved');
  });

  it('连续切换以最后一次为准，客户端刚写的其他设置不会被盖掉', async () => {
    const prefs = usePrefsFile(ref(false));
    const { file, handle } = fakePrefs(PREFS);
    await prefs.link(handle);
    file.content += 'added=1\r\n';
    void prefs.set(true);
    void prefs.set(false);
    await prefs.set(true);
    expect(file.content).toBe(`${PREFS}added=1\r\n${SHIP_TEXT_LINE}\r\n`);
  });

  it('没选成、选错文件时不同步，开关只影响预览', async () => {
    const on = ref(false);
    const prefs = usePrefsFile(on);
    await prefs.link(undefined);
    expect(prefs.status.value).toBe('notOpened');
    const { file, handle } = fakePrefs('[core]\nname=x');
    await prefs.link(handle);
    expect(prefs.status.value).toBe('wrong');
    await prefs.set(true);
    expect(on.value).toBe(true);
    expect(file.content).toBe('[core]\nname=x');
  });

  it('写不进去就停止同步，文件不变，开关照样切换', async () => {
    const on = ref(false);
    const prefs = usePrefsFile(on);
    const { file, handle } = fakePrefs(PREFS);
    await prefs.link(handle);
    file.denied = true;
    await prefs.set(true);
    expect(on.value).toBe(true);
    expect(prefs.linked.value).toBe(false);
    expect(prefs.status.value).toBe('failed');
    expect(file.content).toBe(PREFS);
  });
});
