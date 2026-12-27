import { describe, expect, it } from 'vitest';
import { Batch, type FileReport, rawSize, receive, report } from '../downloads';
import { createSource } from '../source';

const send = (name: string, state: FileReport['state'], part: number, packed = 100) =>
  report({ id: name, name, packed, state, part });

describe('下载进度', () => {
  it('当前文件下载完才换下一个；总进度按压缩后的大小算，不算配方', () => {
    const batch = new Batch();
    batch.begin();
    send('res:/x/hull.black', 'start', 0);
    send('res:/x/hull.black', 'done', 1);
    expect(batch.progress).toEqual({ file: undefined, part: 1, whole: 0 });
    send('res:/x/a.dds', 'start', 0);
    send('res:/x/b.dds', 'start', 0, 300);
    send('res:/x/b.dds', 'going', 0.5, 300);
    send('res:/x/a.dds', 'going', 0.5);
    expect(batch.progress).toEqual({ file: 'a.dds', part: 0.5, whole: 0.5 });
    send('res:/x/a.dds', 'done', 1);
    expect(batch.progress).toEqual({ file: 'b.dds', part: 0.5, whole: 250 / 400 });
    batch.end();
  });

  it('事先知道总大小时按它算，算出来之前是 0', async () => {
    const batch = new Batch();
    batch.begin(Promise.resolve(1000));
    send('a.dds', 'start', 0);
    send('a.dds', 'done', 1);
    expect(batch.progress.whole).toBe(0);
    await Promise.resolve();
    expect(batch.progress.whole).toBe(0.1);
    batch.end();
  });

  it('上一次加载留下的和下载失败的不算；停了以后不再收', () => {
    const batch = new Batch();
    batch.begin();
    send('old.dds', 'going', 0.5);
    expect(batch.progress.file).toBeUndefined();
    send('bad.dds', 'start', 0);
    send('bad.dds', 'failed', 0);
    expect(batch.progress).toEqual({ file: undefined, part: 0, whole: 0 });
    batch.end();
    send('new.dds', 'start', 0);
    expect(batch.progress.file).toBeUndefined();
  });

  it('从 DDS 文件头算出解压后的大小', () => {
    const head = new Uint8Array(148);
    const view = new DataView(head.buffer);
    view.setUint32(0, 0x44445320);
    view.setUint32(12, 8, true);
    view.setUint32(16, 8, true);
    view.setUint32(28, 4, true);
    view.setUint32(84, 0x44585431); // DXT1
    expect(rawSize(head)).toBe(128 + 32 + 8 + 8 + 8);
    expect(rawSize(new Uint8Array(200))).toBeUndefined();
  });

  it('分几块到的内容拼回原样', async () => {
    const body = new ReadableStream<Uint8Array>({
      start(stream) {
        stream.enqueue(new Uint8Array([1, 2]));
        stream.enqueue(new Uint8Array([3]));
        stream.close();
      },
    });
    const parts: number[] = [];
    const whole = await receive(
      new Response(body),
      { id: 'a', name: 'a.black', packed: 1 },
      ({ part }) => parts.push(part),
    );
    expect([...whole]).toEqual([1, 2, 3]);
    expect(parts[0]).toBe(0.5);
  });

  it('读文件时报告开始和结束，失败也报告', async () => {
    const seen: string[] = [];
    let ok = true;
    const source = createSource(
      () => '/m',
      async (url) => {
        if (url.includes('folder')) return Response.json({ 'a.dds': ['aa/1', 5] });
        if (!ok) throw new Error('offline');
        return new Response('x');
      },
      ({ name, state }) => state !== 'going' && seen.push(`${name} ${state}`),
    );
    await source.read('res:/X/a.dds');
    ok = false;
    await expect(source.read('res:/x/a.dds')).rejects.toThrow('offline');
    expect(seen).toEqual([
      'res:/x/a.dds start',
      'res:/x/a.dds done',
      'res:/x/a.dds start',
      'res:/x/a.dds failed',
    ]);
  });
});
