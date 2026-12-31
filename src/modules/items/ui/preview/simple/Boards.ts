/** 星门的牌子和轮换的宣传海报：一块一个矩形，直接加到画面上 */
import {
  AddEquation,
  CustomBlending,
  DoubleSide,
  Group,
  Matrix4,
  Mesh,
  OneFactor,
  OneMinusSrcAlphaFactor,
  PlaneGeometry,
  Quaternion,
  ShaderMaterial,
  type Texture,
  Vector3,
} from 'three';
import type { BoardsHead } from '../../../../../../scripts/map-models/boards.mjs';
import type { Follow } from '../effects';

/** 按名字取一张图，没到的是 undefined */
export type Picture = (name: string) => Texture | undefined;

export interface BoardsFrame {
  /** 哪个实体，决定从第几张海报开始 */
  id: number;
  signs?: Readonly<Record<number, string>>;
  posters: boolean;
  /** 关了动画时是 undefined，海报停在第一张 */
  seconds?: number;
  follow?: Follow;
}

/** 每张海报多少秒；下一张提前多少秒下载 */
const POSTER = { period: 12, ahead: 2 };

const VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const FRAGMENT = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tSign;
uniform float uGain;
void main() {
  // 从背面看时左右翻过来，两面都能读；图片第一行在最上面，所以上下也翻
  vec4 sign = texture2D(tSign, vec2(gl_FrontFacing ? vUv.x : 1.0 - vUv.x, 1.0 - vUv.y));
  vec3 color = sign.rgb * sign.a * uGain;
  gl_FragColor = vec4(color, max(color.r, max(color.g, color.b)));
}`;

const materialOf = (gain: number) =>
  new ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    uniforms: { tSign: { value: null }, uGain: { value: gain } },
    side: DoubleSide,
    toneMapped: false,
    transparent: true,
    depthWrite: false,
    blending: CustomBlending,
    blendEquation: AddEquation,
    blendSrc: OneFactor,
    blendDst: OneFactor,
    blendSrcAlpha: OneFactor,
    blendDstAlpha: OneMinusSrcAlphaFactor,
  });

/** 这一刻是第几张，和要提前下载的那一张 */
export function posterAt(id: number, seconds: number | undefined, count: number) {
  const at = (time: number) => ((id % 6) + Math.floor(time / POSTER.period)) % count;
  if (seconds === undefined) return { now: at(0), next: at(0), last: at(0) };
  return {
    now: at(seconds),
    next: at(seconds + POSTER.ahead),
    last: at(Math.max(0, seconds - POSTER.period)),
  };
}

export class Boards {
  readonly object = new Group();
  private readonly plane = new PlaneGeometry(1, 1);
  private readonly boards: { usage: number; bone?: number; at: Matrix4; mesh: Mesh }[];
  private readonly posters: { images: string[]; bone?: number; at: Matrix4; mesh: Mesh }[];

  constructor({ boards, posters }: BoardsHead) {
    this.boards = boards.map(({ usage, bone, position, rotation, scaling }) => {
      const at = new Matrix4().compose(
        new Vector3(...position),
        new Quaternion(...rotation),
        new Vector3(...scaling),
      );
      return { usage, bone, at, mesh: this.add(0.95) };
    });
    this.posters = posters.map(({ matrix, bone, images }) => ({
      images,
      bone,
      at: new Matrix4().fromArray(matrix),
      mesh: this.add(0.8),
    }));
  }

  private add(gain: number): Mesh {
    const mesh = new Mesh(this.plane, materialOf(gain));
    mesh.matrixAutoUpdate = false;
    mesh.frustumCulled = false;
    this.object.add(mesh);
    return mesh;
  }

  /** 换成这个实体的图；没到的先空着。@returns 有没有要换图的 */
  show({ id, signs, posters, seconds, follow }: BoardsFrame, picture: Picture): boolean {
    const put = (mesh: Mesh, at: Matrix4, bone: number | undefined, image?: Texture) => {
      mesh.visible = !!image;
      if (!image) return;
      (mesh.material as ShaderMaterial).uniforms.tSign!.value = image;
      if (bone === undefined || !follow) mesh.matrix.copy(at);
      else mesh.matrix.multiplyMatrices(follow(bone), at);
    };
    for (const { usage, at, bone, mesh } of this.boards) {
      const name = signs?.[usage];
      put(mesh, at, bone, name ? picture(name) : undefined);
    }
    for (const { images, at, bone, mesh } of this.posters) {
      if (!posters) {
        mesh.visible = false;
        continue;
      }
      const { now, next, last } = posterAt(id, seconds, images.length);
      const [image, before] = [picture(images[now]!), picture(images[last]!)];
      picture(images[next]!);
      put(mesh, at, bone, image ?? before);
    }
    return posters && seconds !== undefined && this.posters.some(({ images }) => images.length > 1);
  }

  dispose(): void {
    this.plane.dispose();
    for (const { mesh } of [...this.boards, ...this.posters]) {
      (mesh.material as ShaderMaterial).dispose();
    }
  }
}
