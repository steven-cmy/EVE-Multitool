/** 沿路线走的光点要的两样数据：路线，和每个点。格式是读客户端的文件看出来的 */

/** 一个像素是路线上的一处，一行是一条路线 */
export interface Routes {
  width: number;
  height: number;
  /** 每个像素 x、y、z、1 */
  data: Float32Array<ArrayBuffer>;
}

export interface TrafficData {
  routes: Map<string, Routes>;
  /** 每个点依次是偏移 3、第几条路线、大小、快慢、颜色、起点；键见 `spotsKey` */
  spots: Map<string, Float32Array<ArrayBuffer>>;
}

export const spotsKey = ({ spots, mesh }: { spots: string; mesh: number }): string =>
  `${spots}#${mesh}`;

const HEADER = 128;
/** D3DFMT_R32F */
const FLOAT_FORMAT = 114;
const WIDTH = 256;

/** 路线贴图：没压缩的 32 位浮点单通道 DDS，每三行是一条路线的 x、y、z */
export function readRoutes(body: Uint8Array): Routes {
  const view = new DataView(body.buffer, body.byteOffset, body.byteLength);
  if (body.byteLength < HEADER || view.getUint32(0, false) !== 0x44445320) {
    throw new Error('not a DDS file');
  }
  const [rows, width, format] = [12, 16, 84].map((at) => view.getUint32(at, true)) as [
    number,
    number,
    number,
  ];
  if (format !== FLOAT_FORMAT || width !== WIDTH || rows === 0 || rows % 3 !== 0) {
    throw new Error(`unexpected route texture: ${width} × ${rows}, format ${format}`);
  }
  if (body.byteLength < HEADER + width * rows * 4) throw new Error('route texture is cut short');
  const height = rows / 3;
  const data = new Float32Array(width * height * 4);
  for (let route = 0; route < height; route++) {
    for (let x = 0; x < width; x++) {
      const to = (route * width + x) * 4;
      for (let axis = 0; axis < 3; axis++) {
        const from = (route * 3 + axis) * width + x;
        data[to + axis] = view.getFloat32(HEADER + from * 4, true);
      }
      data[to + 3] = 1;
    }
  }
  return { width, height, data };
}
