/** 读 DDS 贴图：游戏用的几种块压缩格式，原样交给显卡，不解压；没压缩的和立体贴图转成 RGBA */
import { unpackBlocks } from '@/shared/image/blocks';

export type BlockFormat = 'bc1' | 'bc2' | 'bc3' | 'bc4' | 'bc5' | 'bc6h' | 'bc7';

export interface DdsImage {
  /** `rgba8`、`r8` 是没压缩的，只留最大的一级 */
  format: BlockFormat | 'rgba8' | 'r8';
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
  DXT3: 'bc2',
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
  74: 'bc2',
  75: 'bc2',
  77: 'bc3',
  78: 'bc3',
  80: 'bc4',
  83: 'bc5',
  // 有符号的 BC6H；星云背景只有这一种
  96: 'bc6h',
  98: 'bc7',
  99: 'bc7',
};

/** caps2 里的立方体标志 */
const CUBE = 0x200;

export function parseDds(buffer: ArrayBuffer): DdsImage {
  const view = new DataView(buffer);
  if (buffer.byteLength < 128 || view.getUint32(0, false) !== 0x44445320) {
    throw new Error('not a DDS file');
  }
  const fourCC = String.fromCharCode(...new Uint8Array(buffer, 84, 4));
  const height = view.getUint32(12, true);
  const width = view.getUint32(16, true);
  // caps2 里的立体贴图标志
  const depth = view.getUint32(112, true) & 0x200000 ? Math.max(1, view.getUint32(24, true)) : 0;
  const slices = depth ? { depth } : {};
  if (view.getUint32(84, true) === 0) {
    // 没压缩的：8 位灰度、24 位 BGR、32 位 BGRA
    const bytes = view.getUint32(88, true) / 8;
    const count = width * height * (depth || 1);
    const known =
      bytes === 1 || ((bytes === 3 || bytes === 4) && view.getUint32(92, true) === 0xff0000);
    if (!known || buffer.byteLength < 128 + count * bytes) {
      throw new Error('unsupported uncompressed DDS');
    }
    const rgba = (offset: number, pixels: number) => {
      const from = new Uint8Array(buffer, offset, pixels * bytes);
      const data = new Uint8Array(pixels * 4);
      for (let i = 0, p = 0; i < data.length; i += 4, p += bytes) {
        data[i] = from[bytes === 1 ? p : p + 2]!;
        data[i + 1] = from[bytes === 1 ? p : p + 1]!;
        data[i + 2] = from[p]!;
        data[i + 3] = bytes === 4 ? from[p + 3]! : 255;
      }
      return data;
    };
    if (view.getUint32(112, true) & CUBE) {
      let offset = 128;
      const faces = Array.from({ length: 6 }, () =>
        Array.from({ length: Math.max(1, view.getUint32(28, true)) }, (_, level): DdsLevel => {
          const w = Math.max(1, width >> level);
          const h = Math.max(1, height >> level);
          const start = offset;
          offset += w * h * bytes;
          if (offset > buffer.byteLength) throw new Error('unsupported uncompressed DDS');
          return { data: rgba(start, w * h), width: w, height: h };
        }),
      );
      return { format: 'rgba8', width, height, mipmaps: faces[0]!, faces };
    }
    if (bytes === 1) {
      const data = new Uint8Array(buffer, 128, count);
      return { format: 'r8', width, height, ...slices, mipmaps: [{ data, width, height }] };
    }
    const data = rgba(128, count);
    return { format: 'rgba8', width, height, ...slices, mipmaps: [{ data, width, height }] };
  }
  // D3DFMT_A32B32G32R32F：小的颜色条用，超过 1 的压到 1
  if (view.getUint32(84, true) === 116) {
    const from = new Float32Array(buffer.slice(128, 128 + width * height * 16));
    const data = Uint8Array.from(from, (value) =>
      Math.round(Math.min(1, Math.max(0, value)) * 255),
    );
    return { format: 'rgba8', width, height, mipmaps: [{ data, width, height }] };
  }
  const extended = fourCC === 'DX10';
  const format = extended ? DXGI[view.getUint32(128, true)] : FOUR_CC[fourCC];
  if (!format) {
    throw new Error(`unsupported DDS format: ${extended ? view.getUint32(128, true) : fourCC}`);
  }
  if (depth && (format === 'bc1' || format === 'bc3')) {
    // 显卡不收压缩的立体贴图，先解开
    const offset = extended ? 148 : 128;
    const data = unpackBlocks(new Uint8Array(buffer, offset), format, width, height, depth);
    return { format: 'rgba8', width, height, depth, mipmaps: [{ data, width, height }] };
  }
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
  if (view.getUint32(112, true) & CUBE) {
    const faces = Array.from({ length: 6 }, face);
    return { format, width, height, mipmaps: faces[0]!, faces };
  }
  return { format, width, height, mipmaps: face() };
}
