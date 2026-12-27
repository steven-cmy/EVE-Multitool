import { describe, expect, it, vi } from 'vitest';
import { chosenOf, type ModelSource } from '../modelApi';
import { createSource } from '../source';

const folders: Record<string, object> = {
  'res:/dx9/ship': { 'a.dds': ['aa/1', 100], 'copy.dds': ['aa/1', 100], 'b.gr2': ['bb/2', 50] },
};

const setup = () => {
  const get = vi.fn(async (url: string) => {
    const path = new URL(url, 'http://x').searchParams.get('path');
    return path === null ? new Response(url) : Response.json(folders[path] ?? {});
  });
  return { get, source: createSource(() => '/m', get) };
};

describe('客户端资源的下载', () => {
  it('路径不分大小写，按清单里的下载路径取', async () => {
    const { source } = setup();
    const body = await source.read('res:/DX9/ship/A.dds');
    expect(new TextDecoder().decode(body)).toBe('/m/files/aa/1.bin');
    const small = await source.read('res:/dx9/ship/a.dds', undefined, 1024);
    expect(new TextDecoder().decode(small)).toBe('/m/files/aa/1.bin?max=1024');
    expect(await source.read('res:/dx9/ship/none.dds')).toBeUndefined();
    expect(await source.has('res:/dx9/other/a.dds')).toBe(false);
    expect(await source.has('res:/dx9/ship/constructor')).toBe(false);
  });

  it('同一个目录的清单只读一次；读失败的下次重试', async () => {
    const { get, source } = setup();
    get.mockRejectedValueOnce(new Error('offline'));
    await expect(source.has('res:/dx9/ship/a.dds')).rejects.toThrow('offline');
    expect(await source.has('res:/dx9/ship/a.dds')).toBe(true);
    expect(await source.has('res:/dx9/ship/b.gr2')).toBe(true);
    expect(get).toHaveBeenCalledTimes(2);
  });

  it('列出目录里的全部文件', async () => {
    const { source } = setup();
    expect(await source.list('res:/DX9/ship')).toHaveLength(3);
    expect((await source.list('res:/dx9/ship'))[0]).toBe('res:/dx9/ship/a.dds');
  });

  it('内容相同的文件只算一次大小', async () => {
    const { source } = setup();
    const names = ['a.dds', 'copy.dds', 'b.gr2', 'none.dds'].map((name) => `res:/dx9/ship/${name}`);
    expect(await source.size(names)).toBe(150);
  });
});

describe('换涂装和子系统', () => {
  const look = (faction: string) => ({ faction, materials: [], patternMaterials: [] });
  const model: ModelSource = {
    hull: 'h',
    faction: 'f',
    race: 'r',
    backdrop: 'none',
    look: look('own'),
    skins: [{ id: 7, name: { en: 'x' }, look: look('worn') }],
  };

  it('没换涂装用这艘船自己的材质；不适用的涂装报错', () => {
    expect(chosenOf(model, { ship: 1 }).look?.faction).toBe('own');
    expect(chosenOf(model, { ship: 1, skin: 7, parts: '3122' })).toEqual({
      look: look('worn'),
      parts: [3, 1, 2, 2],
    });
    expect(() => chosenOf(model, { ship: 1, skin: 8 })).toThrow();
  });
});
