/** 读 DDS 贴图：游戏用的几种块压缩格式，原样交给显卡，不解压；没压缩的只有几张颜色条 */

export type BlockFormat = 'bc1' | 'bc3' | 'bc4' | 'bc5' | 'bc6h' | 'bc7';

export interface DdsImage {
  /** `rgba8` 是没压缩的，只留最大的一级 */
  format: BlockFormat | 'rgba8';
  width: number;
  height: number;
  /** 立体贴图有几层，各层在 `data` 里依次排 */
  depth?: number;
  /** 从大到小 */
  mipmaps: DdsLevel[];
  /** 立方体贴图的六面（+x −x +y −y +z −z），每面各级；`mipmaps` 是第一面 */
  faces?: DdsLevel[][];
}
export interface DdsLevel {
  data: Uint8Array;
  width: number;
  height: number;
}

const FOUR_CC: Record<string, BlockFormat> = {
  DXT1: 'bc1',
  DXT5: 'bc3',
  ATI1: 'bc4',
  BC4U: 'bc4',
  ATI2: 'bc5',
  BC5U: 'bc5',
};
/** DXGI_FORMAT 编号（无符号和 sRGB 两种写法） */
const DXGI: Record<number, BlockFormat> = {
  71: 'bc1',
  72: 'bc1',
  77: 'bc3',
  78: 'bc3',
  80: 'bc4',
  83: 'bc5',
  // 有符号的 BC6H；星云背景只有这一种
  96: 'bc6h',
  98: 'bc7',
  99: 'bc7',
};

export function parseDds(buffer: ArrayBuffer): DdsImage {
  const view = new DataView(buffer);
  if (buffer.byteLength < 128 || view.getUint32(0, false) !== 0x44445320) {
    throw new Error('not a DDS file');
  }
  const fourCC = String.fromCharCode(...new Uint8Array(buffer, 84, 4));
  // 没压缩的 32 位 BGRA
  if (view.getUint32(84, true) === 0 && view.getUint32(88, true) === 32) {
    const height = view.getUint32(12, true);
    const width = view.getUint32(16, true);
    if (buffer.byteLength < 128 + width * height * 4 || view.getUint32(92, true) !== 0xff0000) {
      throw new Error('unsupported uncompressed DDS');
    }
    const data = new Uint8Array(buffer.slice(128, 128 + width * height * 4));
    for (let i = 0; i < data.length; i += 4) {
      [data[i], data[i + 2]] = [data[i + 2]!, data[i]!];
    }
    return { format: 'rgba8', width, height, mipmaps: [{ data, width, height }] };
  }
  // 没压缩的 24 位 BGR 立体贴图，只有噪声图是这样
  if (view.getUint32(84, true) === 0 && view.getUint32(88, true) === 24) {
    const height = view.getUint32(12, true);
    const width = view.getUint32(16, true);
    const depth = Math.max(1, view.getUint32(24, true));
    const count = width * height * depth;
    if (buffer.byteLength < 128 + count * 3 || view.getUint32(92, true) !== 0xff0000) {
      throw new Error('unsupported uncompressed DDS');
    }
    const from = new Uint8Array(buffer, 128);
    const data = new Uint8Array(count * 4);
    for (let i = 0; i < count; i++) {
      data.set([from[i * 3 + 2]!, from[i * 3 + 1]!, from[i * 3]!, 255], i * 4);
    }
    return { format: 'rgba8', width, height, depth, mipmaps: [{ data, width, height }] };
  }
  const extended = fourCC === 'DX10';
  const format = extended ? DXGI[view.getUint32(128, true)] : FOUR_CC[fourCC];
  if (!format) {
    throw new Error(`unsupported DDS format: ${extended ? view.getUint32(128, true) : fourCC}`);
  }
  const height = view.getUint32(12, true);
  const width = view.getUint32(16, true);
  const levels = Math.max(1, view.getUint32(28, true));
  const block = format === 'bc1' || format === 'bc4' ? 8 : 16;
  let offset = extended ? 148 : 128;
  const face = (): DdsLevel[] => {
    const found: DdsLevel[] = [];
    for (let level = 0; level < levels; level++) {
      const w = Math.max(1, width >> level);
      const h = Math.max(1, height >> level);
      const size = Math.ceil(w / 4) * Math.ceil(h / 4) * block;
      if (offset + size > buffer.byteLength) break;
      found.push({ data: new Uint8Array(buffer, offset, size), width: w, height: h });
      offset += size;
    }
    if (found.length === 0) {
      throw new Error('DDS file has no image data');
    }
    return found;
  };
  // caps2 里的立方体标志
  if (view.getUint32(112, true) & 0x200) {
    const faces = Array.from({ length: 6 }, face);
    return { format, width, height, mipmaps: faces[0]!, faces };
  }
  return { format, width, height, mipmaps: face() };
}
