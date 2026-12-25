/** 读 DDS 贴图：游戏用的几种块压缩格式，原样交给显卡，不解压 */

export type BlockFormat = 'bc1' | 'bc3' | 'bc4' | 'bc5' | 'bc7';

export interface DdsImage {
  format: BlockFormat;
  width: number;
  height: number;
  /** 从大到小 */
  mipmaps: { data: Uint8Array; width: number; height: number }[];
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
  98: 'bc7',
  99: 'bc7',
};

export function parseDds(buffer: ArrayBuffer): DdsImage {
  const view = new DataView(buffer);
  if (buffer.byteLength < 128 || view.getUint32(0, false) !== 0x44445320) {
    throw new Error('not a DDS file');
  }
  const fourCC = String.fromCharCode(...new Uint8Array(buffer, 84, 4));
  const extended = fourCC === 'DX10';
  const format = extended ? DXGI[view.getUint32(128, true)] : FOUR_CC[fourCC];
  if (!format) {
    throw new Error(`unsupported DDS format: ${extended ? view.getUint32(128, true) : fourCC}`);
  }
  const height = view.getUint32(12, true);
  const width = view.getUint32(16, true);
  const levels = Math.max(1, view.getUint32(28, true));
  const block = format === 'bc1' || format === 'bc4' ? 8 : 16;
  const mipmaps: DdsImage['mipmaps'] = [];
  let offset = extended ? 148 : 128;
  for (let level = 0; level < levels; level++) {
    const w = Math.max(1, width >> level);
    const h = Math.max(1, height >> level);
    const size = Math.ceil(w / 4) * Math.ceil(h / 4) * block;
    if (offset + size > buffer.byteLength) {
      break;
    }
    mipmaps.push({ data: new Uint8Array(buffer, offset, size), width: w, height: h });
    offset += size;
  }
  if (mipmaps.length === 0) {
    throw new Error('DDS file has no image data');
  }
  return { format, width, height, mipmaps };
}
