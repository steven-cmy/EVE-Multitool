import { shallowRef } from 'vue';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseProfile, serializeProfile } from '@/modules/overview/domain/profile';
import { buildStarter } from '@/modules/overview/domain/starter';
import { useDiskFile } from '../useDiskFile';

const NAMES = { all: 'All', ships: 'Ships', pve: 'PvE', travel: 'Travel', mining: 'Mining' };

/** 内存里的假文件：和浏览器一样，close 之后内容才生效 */
function fakeFile(content: string) {
  const file = { content, denied: false };
  const handle = {
    name: 'my.yaml',
    getFile: async () => ({ text: async () => file.content }),
    createWritable: async () => {
      if (file.denied) throw new DOMException('no', 'NotAllowedError');
      let draft = '';
      return {
        write: async (text: string) => void (draft += text),
        close: async () => void (file.content = draft),
        abort: async () => undefined,
      };
    },
  } as unknown as FileSystemFileHandle;
  return { file, handle };
}

function setup() {
  const text = serializeProfile(buildStarter([], NAMES));
  const profile = shallowRef<ReturnType<typeof parseProfile> | undefined>(parseProfile(text));
  const disk = useDiskFile(profile);
  const { file, handle } = fakeFile(text);
  disk.bind(handle, text);
  const change = () => {
    const next = parseProfile(serializeProfile(profile.value!));
    next.tabs[0]!.name = 'Renamed';
    profile.value = next;
  };
  return { text, profile, disk, file, change };
}

describe('保存回磁盘上的总览文件', () => {
  afterEach(() => vi.restoreAllMocks());

  it('改动后可以保存，写入的就是导出的内容', async () => {
    const { profile, disk, file, change } = setup();
    expect(disk.dirty.value).toBe(false);
    change();
    expect(disk.dirty.value).toBe(true);
    expect(await disk.save()).toBe('saved');
    expect(file.content).toBe(serializeProfile(profile.value!));
    expect(disk.dirty.value).toBe(false);
  });

  it('文件在外面被改过就不写，确认后才覆盖', async () => {
    const { profile, disk, file, change } = setup();
    change();
    file.content = 'other';
    expect(await disk.save()).toBe('changed');
    expect(file.content).toBe('other');
    expect(await disk.save(true)).toBe('saved');
    expect(file.content).toBe(serializeProfile(profile.value!));
  });

  it('没得到授权时原文件不变，改动仍算未保存', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { text, disk, file, change } = setup();
    change();
    file.denied = true;
    expect(await disk.save()).toBe('denied');
    expect(file.content).toBe(text);
    expect(disk.dirty.value).toBe(true);
  });
});
