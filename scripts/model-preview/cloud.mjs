/**
 * 受损星门周围的体积云。客户端用两份立体数据（`.vta`）：浓度和温度。这里把配方里的参数读出来，
 * 数据缩成一半大，再算好从正上方照下来的光穿过了多厚的云。
 */

/** 只画这一种云；朱庇特星门、扎尔扎克和副本里的不画 */
const OURS = /\/fisfx\/vdb\/unique\/damagedgate\//i;
/** 大的那一份解开有 200 多兆，预览用小的 */
const lowdetail = (path) => path.toLowerCase().replace(/(_lowdetail)?\.vta$/, '_lowdetail.vta');
const named = (list, value) =>
  Object.fromEntries((list ?? []).map((item) => [item.name, value(item)]));

/** @param node EveChildCloud2；不是这一种的没有 */
export function cloudOf({ effect, lights = [] }, matrix) {
  const maps = named(effect?.resources, (item) => item.resourcePath ?? '');
  if (!OURS.test(maps.DensityMap ?? '')) return undefined;
  const { Density, AbsorptionPhase, IntegrationSteps, TemperatureControl, Albedo } = named(
    [...(effect.constParameters ?? []), ...(effect.parameters ?? [])],
    (item) => [item.value ?? 0].flat(),
  );
  return {
    matrix,
    volumes: [lowdetail(maps.DensityMap), lowdetail(maps.TemperatureMap)],
    ramp: maps.TemperatureGradientMap,
    density: Density[0],
    phase: AbsorptionPhase[0],
    steps: Math.round(IntegrationSteps[0]),
    heat: TemperatureControl.slice(0, 3),
    albedo: Albedo.slice(0, 3),
    // 位置和范围都是云自己的坐标，从 -0.5 到 0.5；亮度的算法照引擎公开的源码
    lamps: lights
      .slice(0, 4)
      .map(({ position, radius, innerRadius = 0, color, brightness = 1 }) => {
        const inner = Math.min(1, Math.max(0, innerRadius / radius));
        const level = brightness * (inner * 2 + 1) ** 3;
        return {
          position: [...position],
          radius,
          inner,
          color: [0, 1, 2].map((i) => color[i] * level),
        };
      }),
  };
}

/** 文件头这么长，后面是 zlib 压缩的 */
const PACKED_FROM = 92;
/** 逐字节读：最低位是 0 的就是一格；是 1 的去掉最低位，下一个字节是再重复几次 */
async function readVolume(file) {
  const head = new DataView(file.buffer, file.byteOffset, file.byteLength);
  if (file.byteLength < 100 || head.getUint32(0) !== 0x56544100) throw new Error('not a .vta file');
  const size = [40, 44, 48].map((at) => head.getUint32(at, true));
  const stream = new Blob([file.subarray(PACKED_FROM)])
    .stream()
    .pipeThrough(new DecompressionStream('deflate'));
  const runs = new Uint8Array(await new Response(stream).arrayBuffer());
  const cells = new Uint8Array(size[0] * size[1] * size[2]);
  let at = 0;
  for (let i = 0; i < runs.length; i++) {
    const value = runs[i] & 254;
    cells[at++] = value;
    if (runs[i] & 1) {
      const more = runs[++i];
      cells.fill(value, at, at + more);
      at += more;
    }
  }
  if (at !== cells.length) throw new Error(`broken .vta file: ${at} of ${cells.length}`);
  return { size, cells };
}

/** 两边各缩一半，取平均 */
function halve({ size: [w, h], cells }, [tw, th, td]) {
  const out = new Uint8Array(tw * th * td);
  let to = 0;
  for (let z = 0; z < td; z++) {
    for (let y = 0; y < th; y++) {
      let from = (z * 2 * h + y * 2) * w;
      for (let x = 0; x < tw; x++, from += 2, to++) {
        const [right, up, back] = [from + 1, from + w, from + w * h];
        out[to] =
          (cells[from] +
            cells[right] +
            cells[up] +
            cells[up + 1] +
            cells[back] +
            cells[back + 1] +
            cells[back + w] +
            cells[back + w + 1]) >>
          3;
      }
    }
  }
  return out;
}

/** 算光的那一份再小这么多倍，和客户端一样 */
const COARSER = 2;

/**
 * @returns cells 每格两个数：浓度、温度；shade 每格是从正上方到这里穿过了多厚的云，乘 `thickest` / 255 是
 * 浓度乘距离，距离以云的高为 1
 */
export async function cloudVolume(density, temperature) {
  const [thick, hot] = await Promise.all([density, temperature].map(readVolume));
  const size = thick.size.map((n) => n >> 1);
  const [w, h, d] = size;
  const [mass, heat] = [thick, hot].map((volume) => halve(volume, size));
  const cells = new Uint8Array(mass.length * 2);
  for (let i = 0; i < mass.length; i++) {
    cells[i * 2] = mass[i];
    cells[i * 2 + 1] = heat[i];
  }
  const [sw, sh, sd] = size.map((n) => Math.floor(n / COARSER));
  const depth = new Float32Array(sw * sh * sd);
  let thickest = 0;
  for (let z = 0; z < sd; z++) {
    for (let x = 0; x < sw; x++) {
      let sum = 0;
      for (let y = sh - 1; y >= 0; y--) {
        const here = mass[(z * COARSER * h + y * COARSER) * w + x * COARSER] / 255 / sh;
        depth[(z * sh + y) * sw + x] = sum + here / 2;
        sum += here;
      }
      thickest = Math.max(thickest, sum);
    }
  }
  const shade = Uint8Array.from(depth, (value) => Math.round((value / thickest) * 255));
  return { size: [w, h, d], cells, shadeSize: [sw, sh, sd], shade, thickest };
}
