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
    view.setUint32(112, 0x200000, true);
    view.setUint32(88, 24, true);
    view.setUint32(92, 0xff0000, true);
    new Uint8Array(buffer).set([1, 2, 3, 4, 5, 6], 128);
    const image = parseDds(buffer);
    expect(image.depth).toBe(2);
    expect([...image.mipmaps[0]!.data]).toEqual([3, 2, 1, 255, 6, 5, 4, 255]);
  });

  it('8 位灰度图原样留着', () => {
    const buffer = dds('', { width: 2, height: 1, levels: 1, body: 2 });
    new DataView(buffer).setUint32(88, 8, true);
    new Uint8Array(buffer).set([7, 9], 128);
    const image = parseDds(buffer);
    expect(image.format).toBe('r8');
    expect([...image.mipmaps[0]!.data]).toEqual([7, 9]);
  });

  it('压缩的立体贴图解开成 RGBA', () => {
    const buffer = dds('DXT5', { width: 4, height: 4, levels: 1, body: 32 });
    const view = new DataView(buffer);
    view.setUint32(24, 2, true);
    view.setUint32(112, 0x200000, true);
    const body = new Uint8Array(buffer, 128);
    // 第一层：透明度 200 和 100，第 2 个像素取第二个，第 6 个像素（跨字节）取两者之间的第一档；颜色全红
    body.set([200, 100, 0b1000, 0b100, 0, 0, 0, 0, 0x00, 0xf8, 0, 0, 0, 0, 0, 0]);
    // 第二层：颜色是蓝色的后一种
    body.set([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0x1f, 0, 0x55, 0x55, 0x55, 0x55], 16);
    const image = parseDds(buffer);
    expect([image.format, image.depth]).toEqual(['rgba8', 2]);
    const { data } = image.mipmaps[0]!;
    const pixel = (i: number) => [...data.subarray(i * 4, i * 4 + 4)];
    expect(pixel(0)).toEqual([255, 0, 0, 200]);
    expect(pixel(1)).toEqual([255, 0, 0, 100]);
    expect(pixel(3)).toEqual([255, 0, 0, 185]);
    expect(pixel(16)).toEqual([0, 0, 255, 0]);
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

  it('没压缩的立方体贴图读出六面和各级，都换成 RGBA', () => {
    // 每面 2×2 和 1×1，各 4 字节一个像素
    const make = (body: number) => {
      const buffer = dds('', { width: 2, height: 2, levels: 2, body });
      const view = new DataView(buffer);
      view.setUint32(88, 32, true);
      view.setUint32(92, 0xff0000, true);
      view.setUint32(112, 0xfe00, true);
      new Uint8Array(buffer, 128).forEach((_, i, all) => (all[i] = i));
      return buffer;
    };
    const image = parseDds(make(20 * 6));
    expect(image.format).toBe('rgba8');
    expect(image.faces!.map((face) => face.map(({ width, height }) => [width, height]))).toEqual(
      Array(6).fill([
        [2, 2],
        [1, 1],
      ]),
    );
    expect(image.mipmaps).toBe(image.faces![0]);
    expect([...image.faces![1]![0]!.data.subarray(0, 4)]).toEqual([22, 21, 20, 23]);
    expect([...image.faces![5]![1]!.data]).toEqual([118, 117, 116, 119]);
    expect(() => parseDds(make(20 * 6 - 1))).toThrow('unsupported uncompressed DDS');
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
