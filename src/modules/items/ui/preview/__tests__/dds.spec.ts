import { describe, expect, it } from 'vitest';
import { parseDds } from '../dds';

/** 只写解析要用的字段 */
const dds = (
  fourCC: string,
  {
    width,
    height,
    levels,
    dxgi,
    body,
  }: { width: number; height: number; levels: number; dxgi?: number; body: number },
): ArrayBuffer => {
  const head = dxgi === undefined ? 128 : 148;
  const buffer = new ArrayBuffer(head + body);
  const view = new DataView(buffer);
  view.setUint32(0, 0x44445320, false);
  view.setUint32(12, height, true);
  view.setUint32(16, width, true);
  view.setUint32(28, levels, true);
  [...fourCC].forEach((c, i) => view.setUint8(84 + i, c.charCodeAt(0)));
  if (dxgi !== undefined) view.setUint32(128, dxgi, true);
  return buffer;
};

describe('parseDds', () => {
  it('按格式切出每一级', () => {
    const image = parseDds(dds('ATI1', { width: 8, height: 4, levels: 3, body: 16 + 8 + 8 }));
    expect(image.format).toBe('bc4');
    expect(image.mipmaps.map((m) => [m.width, m.height, m.data.byteLength])).toEqual([
      [8, 4, 16],
      [4, 2, 8],
      [2, 1, 8],
    ]);
  });

  it('认扩展文件头里的 BC7', () => {
    const image = parseDds(dds('DX10', { width: 4, height: 4, levels: 1, dxgi: 98, body: 16 }));
    expect(image.format).toBe('bc7');
    expect(image.mipmaps[0]!.data.byteOffset).toBe(148);
  });

  it('立体的噪声图换成 RGBA，记下层数', () => {
    const buffer = dds('', { width: 1, height: 1, levels: 0, body: 6 });
    const view = new DataView(buffer);
    view.setUint32(24, 2, true);
    view.setUint32(88, 24, true);
    view.setUint32(92, 0xff0000, true);
    new Uint8Array(buffer).set([1, 2, 3, 4, 5, 6], 128);
    const image = parseDds(buffer);
    expect(image.depth).toBe(2);
    expect([...image.mipmaps[0]!.data]).toEqual([3, 2, 1, 255, 6, 5, 4, 255]);
  });

  it('没压缩的颜色条换成 RGBA', () => {
    const buffer = dds('', { width: 2, height: 1, levels: 1, body: 8 });
    const view = new DataView(buffer);
    view.setUint32(88, 32, true);
    view.setUint32(92, 0xff0000, true);
    new Uint8Array(buffer).set([1, 2, 3, 4, 5, 6, 7, 8], 128);
    const image = parseDds(buffer);
    expect(image.format).toBe('rgba8');
    expect([...image.mipmaps[0]!.data]).toEqual([3, 2, 1, 4, 7, 6, 5, 8]);
  });

  it('立方体贴图按六个面切开', () => {
    const buffer = dds('DX10', { width: 4, height: 4, levels: 1, dxgi: 96, body: 16 * 6 });
    new DataView(buffer).setUint32(112, 0xfe00, true);
    const image = parseDds(buffer);
    expect(image.format).toBe('bc6h');
    expect(image.faces!.map((face) => face[0]!.data.byteOffset)).toEqual([
      148, 164, 180, 196, 212, 228,
    ]);
  });

  it('文件不完整时只取有数据的级别，一级都没有就报错', () => {
    expect(
      parseDds(dds('ATI2', { width: 8, height: 8, levels: 4, body: 64 })).mipmaps,
    ).toHaveLength(1);
    expect(() => parseDds(dds('ATI2', { width: 8, height: 8, levels: 4, body: 8 }))).toThrow();
  });

  it('不认识的格式和不是 DDS 的文件报错', () => {
    expect(() => parseDds(dds('ABCD', { width: 4, height: 4, levels: 1, body: 16 }))).toThrow(
      'ABCD',
    );
    expect(() => parseDds(new ArrayBuffer(4))).toThrow();
  });
});
