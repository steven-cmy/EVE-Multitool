/** 单独看一件装备时的场景：背景、带网格的淡蓝色地面，和地面下的倒影 */
import {
  AdditiveBlending,
  type BufferGeometry,
  type CompressedCubeTexture,
  DetachedBindMode,
  DoubleSide,
  Group,
  LinearMipmapLinearFilter,
  type Material,
  Mesh,
  PlaneGeometry,
  RepeatWrapping,
  ShaderMaterial,
  SkinnedMesh,
  type Texture,
  Vector3,
  Vector4,
} from 'three';
import type { ModelStage, StageLayer } from './modelApi';
import { skyMesh } from './sky';

const layerMaterial = (
  { color, map, fade, repeat }: StageLayer,
  texture: (path: string) => Texture | undefined,
): ShaderMaterial => {
  const pattern = texture(map);
  if (pattern) {
    pattern.wrapS = pattern.wrapT = RepeatWrapping;
    // 远处的格子要用小一级的贴图，不然出摩尔纹
    pattern.generateMipmaps = true;
    pattern.minFilter = LinearMipmapLinearFilter;
    pattern.anisotropy = 16;
    pattern.needsUpdate = true;
  }
  return new ShaderMaterial({
    uniforms: {
      tMap: { value: pattern },
      tFade: { value: texture(fade) },
      uColor: { value: new Vector4(...color) },
      uRepeat: { value: repeat },
    },
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    vertexShader: /* glsl */ `
varying vec2 vAt;
void main() {
  vAt = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`,
    fragmentShader: /* glsl */ `
uniform sampler2D tMap, tFade;
uniform vec4 uColor;
uniform float uRepeat;
varying vec2 vAt;
void main() {
  vec4 color = uColor * texture2D(tMap, vAt * uRepeat) * texture2D(tFade, vAt);
  gl_FragColor = color;
  #include <colorspace_fragment>
}`,
  });
};

export class Stage {
  readonly group = new Group();

  constructor(
    stage: ModelStage,
    sky: CompressedCubeTexture,
    texture: (path: string) => Texture | undefined,
  ) {
    this.group.add(skyMesh(sky, new Vector3(...stage.tint)));
    const floor = new PlaneGeometry(stage.size, stage.size).rotateX(-Math.PI / 2);
    const plane = new Mesh(floor, layerMaterial(stage.plane, texture));
    const grid = new Mesh(floor, layerMaterial(stage.grid, texture));
    grid.material.blending = AdditiveBlending;
    plane.renderOrder = 1;
    grid.renderOrder = 2;
    this.group.add(plane, grid);
  }

  /** 客户端在地面下倒着放了同样的一件，隔着半透明的地面看像倒影 */
  reflect(solid: (geometry: BufferGeometry, material: Material[]) => Mesh, hull: Mesh): void {
    const below = solid(hull.geometry, hull.material as Material[]);
    if (below instanceof SkinnedMesh) below.bindMode = DetachedBindMode;
    below.rotation.z = Math.PI;
    this.group.add(below);
  }
}
