/** 星云背景：客户端的立方体贴图，加一层算出来的星点 */
import {
  BackSide,
  BoxGeometry,
  CompressedCubeTexture,
  type CompressedPixelFormat,
  type CompressedTexture,
  LinearFilter,
  Mesh,
  NoColorSpace,
  RGB_BPTC_SIGNED_Format,
  RGBA_BPTC_Format,
  ShaderMaterial,
  SRGBColorSpace,
  Vector3,
} from 'three';
import type { BlockFormat, DdsImage } from './dds';

/** 贴图存的是线性亮度，数值很低，显示时统一提亮 */
export const SKY_EXPOSURE = 3;

/** 绝大多数是 BC6H，存线性亮度；个别是 BC7，存的是 sRGB 值，显卡读的时候换成线性的 */
const SKY_FORMATS: Partial<
  Record<BlockFormat, [CompressedPixelFormat, typeof SRGBColorSpace | typeof NoColorSpace]>
> = {
  bc6h: [RGB_BPTC_SIGNED_Format, NoColorSpace],
  bc7: [RGBA_BPTC_Format, SRGBColorSpace],
};

export function skyTexture(image: DdsImage): CompressedCubeTexture {
  if (!image.faces) throw new Error('the sky is not a cube map');
  const known = SKY_FORMATS[image.format as BlockFormat];
  if (!known) throw new Error(`unsupported sky format: ${image.format}`);
  const [format, colorSpace] = known;
  const faces = image.faces.map((mipmaps) => ({
    mipmaps,
    width: image.width,
    height: image.height,
  })) as unknown as CompressedTexture[];
  const texture = new CompressedCubeTexture(faces, format);
  texture.colorSpace = colorSpace;
  texture.minFilter = texture.magFilter = LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

/** @param tint 星云乘上的颜色 */
export function skyMesh(texture: CompressedCubeTexture, tint = new Vector3(1, 1, 1)): Mesh {
  const material = new ShaderMaterial({
    uniforms: { tSky: { value: texture }, uExposure: { value: tint.multiplyScalar(SKY_EXPOSURE) } },
    side: BackSide,
    depthWrite: false,
    depthTest: false,
    vertexShader: /* glsl */ `
varying vec3 vDirection;
void main() {
  vDirection = position;
  // 深度固定在最远处，大船的近裁面比这个盒子远，也不会把它裁掉
  gl_Position = (projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0)).xyww;
}`,
    fragmentShader: /* glsl */ `
uniform samplerCube tSky;
uniform vec3 uExposure;
varying vec3 vDirection;
float hash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
/** 每个格子最多一颗星，大小按屏幕像素定，远近都是一个点 */
float stars(vec3 direction, float pixel, float cells, float share) {
  vec3 p = direction * cells;
  vec3 cell = floor(p);
  float pick = hash(cell);
  if (pick > share) return 0.0;
  vec3 at = cell + 0.25 + 0.5 * vec3(hash(cell + 11.0), hash(cell + 23.0), hash(cell + 37.0));
  float away = length(cross(direction, at - p)) / (pixel * cells);
  float level = pow(hash(cell + 51.0), 4.0);
  return exp(-away * away * 2.2) * (0.15 + level);
}
void main() {
  vec3 direction = normalize(vDirection);
  float pixel = max(length(fwidth(direction)), 1e-6);
  // three.js 的环境反射把立方体贴图左右翻转，背景跟它一致
  vec3 nebula = max(vec3(0.0), textureCube(tSky, vec3(-direction.x, direction.yz)).rgb);
  float dim = 1.0 / (1.0 + dot(nebula, vec3(12.0)));
  vec3 light = nebula * uExposure + vec3(0.9, 0.95, 1.0) * dim *
    (stars(direction, pixel, 90.0, 0.02) + stars(direction, pixel, 45.0, 0.012) * 1.6);
  gl_FragColor = vec4(light, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
  });
  const mesh = new Mesh(new BoxGeometry(2, 2, 2), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1;
  return mesh;
}
