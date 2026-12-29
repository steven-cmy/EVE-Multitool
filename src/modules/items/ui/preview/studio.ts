/** 不开天空盒时映在船体上的环境，只用来生成反射 */
import {
  BackSide,
  BoxGeometry,
  Color,
  type CompressedCubeTexture,
  type Material,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  SRGBColorSpace,
} from 'three';

interface Room {
  scene: Scene;
  dispose: () => void;
}

/** 信息窗口里映在船体上的星云。方向和 three.js 的相反，数值要换成亮度 */
export function nebulaRoom(map: CompressedCubeTexture, strength: number): Room {
  const material = new ShaderMaterial({
    uniforms: {
      tMap: { value: map },
      uStrength: { value: strength },
      // 按 sRGB 存的读出来已经是线性的
      uPower: { value: map.colorSpace === SRGBColorSpace ? 1 : 2.2 },
    },
    side: BackSide,
    vertexShader: /* glsl */ `
varying vec3 vDirection;
void main() {
  vDirection = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`,
    fragmentShader: /* glsl */ `
uniform samplerCube tMap;
uniform float uStrength, uPower;
varying vec3 vDirection;
void main() {
  gl_FragColor = vec4(pow(max(textureCube(tMap, -vDirection).rgb, 0.0), vec3(uPower)) * uStrength, 1.0);
}`,
  });
  const scene = new Scene();
  const room = new Mesh(new BoxGeometry(20, 20, 20), material);
  scene.add(room);
  return {
    scene,
    dispose: () => {
      room.geometry.dispose();
      material.dispose();
    },
  };
}

/** 没有星云时用的摄影棚：暗背景加几块柔光板。位置、宽、高、亮度 */
const PANELS: [[number, number, number], number, number, number][] = [
  [[0, 9, 0], 8, 8, 6],
  [[-9, 3, 4], 5, 6, 4],
  [[9, 2, -3], 3, 7, 3],
  [[0, 2, -9], 8, 3, 2],
];

export function studio(): Room {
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
        (mesh.material as Material).dispose();
      }
    },
  };
}
