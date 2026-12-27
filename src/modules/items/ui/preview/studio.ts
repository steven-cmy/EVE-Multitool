/** 预览用的摄影棚：暗背景加几块柔光板，只用来生成反射 */
import { BoxGeometry, BackSide, Color, Mesh, MeshBasicMaterial, PlaneGeometry, Scene } from 'three';

/** 位置、宽、高、亮度 */
const PANELS: [[number, number, number], number, number, number][] = [
  [[0, 9, 0], 8, 8, 6],
  [[-9, 3, 4], 5, 6, 4],
  [[9, 2, -3], 3, 7, 3],
  [[0, 2, -9], 8, 3, 2],
];

export function studio(): { scene: Scene; dispose: () => void } {
  const scene = new Scene();
  const room = new Mesh(
    new BoxGeometry(20, 20, 20),
    new MeshBasicMaterial({ color: new Color(0.045, 0.045, 0.05), side: BackSide }),
  );
  scene.add(room);
  const meshes: Mesh[] = [room];
  for (const [at, width, height, level] of PANELS) {
    const panel = new Mesh(
      new PlaneGeometry(width, height),
      new MeshBasicMaterial({ color: new Color(level, level, level) }),
    );
    panel.position.set(...at);
    panel.lookAt(0, 0, 0);
    meshes.push(panel);
    scene.add(panel);
  }
  return {
    scene,
    dispose: () => {
      for (const mesh of meshes) {
        mesh.geometry.dispose();
        (mesh.material as MeshBasicMaterial).dispose();
      }
    },
  };
}
