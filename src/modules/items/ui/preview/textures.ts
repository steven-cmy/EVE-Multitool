/** 游戏贴图 → three.js 贴图；舰船和天体的预览共用 */
import {
  CompressedCubeTexture,
  CompressedTexture,
  type CompressedPixelFormat,
  CubeTexture,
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

/** 按路径取，每张只做一次；没有的、做不成的是 undefined */
function lookup<T>(images: Map<string, DdsImage>, make: (image: DdsImage) => T | undefined) {
  const made = new Map<string, T | undefined>();
  return (path: string | undefined): T | undefined => {
    const image = path && images.get(path);
    if (!path || !image) return undefined;
    if (!made.has(path)) made.set(path, make(image));
    return made.get(path);
  };
}

/** 平面和立体的贴图 */
export const textureLookup = (
  images: Map<string, DdsImage>,
  onMade?: (texture: Texture) => void,
): ((path: string | undefined) => Texture | undefined) =>
  lookup(images, (image) => {
    const texture = makeTexture(image);
    onMade?.(texture);
    return texture;
  });

/** 立方体贴图 */
export const cubeLookup = (
  images: Map<string, DdsImage>,
): ((path: string | undefined) => Texture | undefined) => lookup(images, makeCube);

/** 六面的顺序照 DDS，不翻转；不是立方体的是 undefined */
function makeCube({ format, width, height, faces }: DdsImage): Texture | undefined {
  if (!faces) return undefined;
  let texture: Texture;
  if (format === 'rgba8' || format === 'r8') {
    const level = (n: number) =>
      new CubeTexture(
        faces.map((levels) => {
          const { data, width: w, height: h } = levels[n]!;
          return new DataTexture(data as Uint8Array<ArrayBuffer>, w, h);
        }) as unknown as HTMLImageElement[],
      );
    texture = level(0);
    // 没压缩的立方体贴图，这里只放第一级以外的
    texture.mipmaps = faces[0]!.slice(1).map((_, n) => level(n + 1)) as never;
  } else {
    texture = new CompressedCubeTexture(
      faces.map((mipmaps) => ({ mipmaps, width, height })) as unknown as CompressedTexture[],
      GL_FORMAT[format],
    );
  }
  texture.magFilter = LinearFilter;
  texture.minFilter = faces[0]!.length > 1 ? LinearMipmapLinearFilter : LinearFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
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
