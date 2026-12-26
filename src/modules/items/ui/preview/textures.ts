/** 游戏贴图 → three.js 贴图；舰船和天体的预览共用 */
import {
  CompressedTexture,
  type CompressedPixelFormat,
  Data3DTexture,
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  RED_GREEN_RGTC2_Format,
  RED_RGTC1_Format,
  RedFormat,
  RepeatWrapping,
  RGB_BPTC_SIGNED_Format,
  RGBA_BPTC_Format,
  RGBA_S3TC_DXT1_Format,
  RGBA_S3TC_DXT3_Format,
  RGBA_S3TC_DXT5_Format,
  type Texture,
  type WebGLRenderer,
} from 'three';
import type { BlockFormat, DdsImage } from './dds';

const GL_FORMAT: Record<BlockFormat, CompressedPixelFormat> = {
  bc1: RGBA_S3TC_DXT1_Format,
  bc2: RGBA_S3TC_DXT3_Format,
  bc3: RGBA_S3TC_DXT5_Format,
  bc4: RED_RGTC1_Format,
  bc5: RED_GREEN_RGTC2_Format,
  bc6h: RGB_BPTC_SIGNED_Format,
  bc7: RGBA_BPTC_Format,
};
const EXTENSION: Record<BlockFormat, string> = {
  bc1: 'WEBGL_compressed_texture_s3tc',
  bc2: 'WEBGL_compressed_texture_s3tc',
  bc3: 'WEBGL_compressed_texture_s3tc',
  bc4: 'EXT_texture_compression_rgtc',
  bc5: 'EXT_texture_compression_rgtc',
  bc6h: 'EXT_texture_compression_bptc',
  bc7: 'EXT_texture_compression_bptc',
};

/** 显卡读不了这种格式时，返回缺的扩展名 */
export function missingExtension(
  renderer: WebGLRenderer,
  images: Iterable<DdsImage>,
): string | undefined {
  for (const { format } of images) {
    if (format === 'rgba8' || format === 'r8') continue;
    if (!renderer.extensions.has(EXTENSION[format])) return EXTENSION[format];
  }
  return undefined;
}

/** 按路径取贴图，每张只做一次；没有的是 undefined */
export function textureLookup(
  images: Map<string, DdsImage>,
  onMade?: (texture: Texture) => void,
): (path: string | undefined) => Texture | undefined {
  const made = new Map<string, Texture>();
  return (path) => {
    const image = path && images.get(path);
    if (!path || !image) return undefined;
    let texture = made.get(path);
    if (!texture) {
      texture = makeTexture(image);
      made.set(path, texture);
      onMade?.(texture);
    }
    return texture;
  };
}

export function makeTexture(image: DdsImage): Texture {
  const { format, width, height, depth } = image;
  if (format === 'rgba8' || format === 'r8') {
    const data = image.mipmaps[0]!.data as Uint8Array<ArrayBuffer>;
    const texture = depth
      ? new Data3DTexture(data, width, height, depth)
      : new DataTexture(data, width, height);
    if (format === 'r8') {
      texture.format = RedFormat;
      texture.unpackAlignment = 1;
    }
    if (texture instanceof Data3DTexture) {
      texture.wrapS = texture.wrapT = texture.wrapR = RepeatWrapping;
    }
    texture.magFilter = texture.minFilter = LinearFilter;
    texture.needsUpdate = true;
    return texture;
  }
  const texture = new CompressedTexture(image.mipmaps, width, height, GL_FORMAT[format]);
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.magFilter = LinearFilter;
  texture.minFilter = image.mipmaps.length > 1 ? LinearMipmapLinearFilter : LinearFilter;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}
