/** 船体自己挡住的太阳光：从太阳那边看一次，记下每处最先照到哪里。挡住的地方几乎全黑，明暗才像游戏里 */
import {
  type BufferGeometry,
  DepthTexture,
  Matrix4,
  type Mesh,
  NearestFilter,
  OrthographicCamera,
  Scene,
  ShaderMaterial,
  UnsignedIntType,
  type Vector3,
  type WebGLRenderer,
  WebGLRenderTarget,
} from 'three';
import { HULL_VERTEX, type SunUniform } from './simpleMaterials';

/** 整个模型分成这么多格；靠得最近时一格和画面上一个像素差不多大 */
const SIZE = 2048;

export class SunShadow {
  private readonly camera = new OrthographicCamera();
  private readonly scene = new Scene();
  private readonly solid = new ShaderMaterial({
    vertexShader: HULL_VERTEX,
    fragmentShader: 'void main() {}',
    colorWrite: false,
  });
  private readonly nothing = new ShaderMaterial({ visible: false });
  private readonly target = new WebGLRenderTarget(SIZE, SIZE, {
    minFilter: NearestFilter,
    magFilter: NearestFilter,
    depthTexture: new DepthTexture(SIZE, SIZE, UnsignedIntType),
  });
  /** 现在记的是哪个模型、太阳在哪边 */
  private drawn: { geometry?: BufferGeometry; key?: string } = {};

  /** 先编译好；`compile` 要在影子的画布上做 */
  warm(renderer: WebGLRenderer, mesh: Mesh): { object: Mesh; within: (run: () => void) => void } {
    const object = mesh.clone();
    object.material = this.solid;
    return {
      object,
      within: (run) => {
        renderer.setRenderTarget(this.target);
        run();
        renderer.setRenderTarget(null);
      },
    };
  }

  /** `moves`：有部件在转，每次都要重画 */
  cast(renderer: WebGLRenderer, mesh: Mesh, sun: SunUniform, moves: boolean): void {
    const { geometry } = mesh;
    const light: Vector3 = sun.uSun.value;
    const key = light.toArray().join();
    if (!moves && this.drawn.geometry === geometry && this.drawn.key === key) return;
    this.drawn = { geometry, key };
    if (!geometry.boundingSphere) geometry.computeBoundingSphere();
    const { center, radius } = geometry.boundingSphere!;
    const { camera } = this;
    [camera.left, camera.right, camera.bottom, camera.top] = [-radius, radius, -radius, radius];
    [camera.near, camera.far] = [0, radius * 2];
    camera.position.copy(center).addScaledVector(light, radius);
    // 从正上方照下来时换一个方向当作上
    camera.up.set(0, Math.abs(light.y) > 0.99 ? 0 : 1, Math.abs(light.y) > 0.99 ? 1 : 0);
    camera.lookAt(center);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld(true);
    // 从 -1 到 1 换成贴图的 0 到 1
    sun.uSunView.value
      .copy(new Matrix4().makeScale(0.5, 0.5, 0.5).setPosition(0.5, 0.5, 0.5))
      .multiply(camera.projectionMatrix)
      .multiply(camera.matrixWorldInverse);
    sun.uSunStep.value = (radius * 2) / SIZE;
    sun.tSun.value = this.target.depthTexture;

    const materials = mesh.material as ShaderMaterial[];
    // 镂空的部分不挡光：不然桁架的影子是整块的
    mesh.material = materials.map(({ defines }) =>
      defines && 'CUTOUT' in defines ? this.nothing : this.solid,
    );
    this.scene.add(mesh);
    renderer.setRenderTarget(this.target);
    renderer.clear();
    renderer.render(this.scene, camera);
    renderer.setRenderTarget(null);
    this.scene.remove(mesh);
    mesh.material = materials;
  }

  dispose(): void {
    this.solid.dispose();
    this.nothing.dispose();
    this.target.depthTexture?.dispose();
    this.target.dispose();
  }
}
