/** 灯光、光束和飞船灯流 → 地图用的文件。配方见 effects.mjs，画法见 AliveParts.ts */
import { joinFile } from './container.mjs';
import { short } from './model.mjs';
import { packMesh } from './packed.mjs';

/**
 * 骨骼编号从“最高一级网格的绑定表”换成骨架里的：两级网格的绑定表不一样。
 * 编号超出范围的当作不动，和预览一样。
 * @param {number[] | undefined} bindings
 */
export const boneFrom =
  (bindings) =>
  ({ bone, ...item }) => {
    const own = bone === undefined ? undefined : bindings?.[bone];
    return own === undefined ? item : { ...item, bone: own };
  };

/** 面片用到的形状接在文件后面，配方里的 `geometry` 换成编号；读不了的面片不画 */
export async function withShapes(meshes, { read, effectMeshOf, log }) {
  const [shapes, parts, known, kept] = [[], [], new Map(), []];
  for (const item of meshes) {
    if (!item.geometry) {
      kept.push(item);
      continue;
    }
    const key = `${item.geometry}#${item.mesh}`;
    if (!known.has(key)) {
      try {
        const body = await read(item.geometry);
        if (!body) throw new Error('not in the client resource list');
        const { areas, ...mesh } = effectMeshOf(body, item.mesh);
        const { head, body: packed } = packMesh(mesh);
        parts.push(packed);
        known.set(key, shapes.push({ ...head, areas }) - 1);
      } catch (error) {
        known.set(key, undefined);
        log(`effect mesh ${key}: ${error instanceof Error ? error.message : error}`);
      }
    }
    const at = known.get(key);
    if (at !== undefined) kept.push({ ...item, geometry: String(at), mesh: 0 });
  }
  return { meshes: kept, shapes, parts };
}

/** 航行灯、光斑；星门再加核心的面片。都没有时是 undefined */
export async function lightsFile({ lights, still, gate, bones }, tools) {
  const own = boneFrom(bones);
  const wanted = gate
    ? still.meshes.filter(({ kind }) => kind === 'layers' || kind === 'flipbook')
    : [];
  const { meshes, shapes, parts } = await withShapes(wanted, tools);
  if (lights.length + still.flares.length + meshes.length === 0) return undefined;
  return joinFile(
    {
      lights: short(lights.map(own)),
      flares: short(still.flares.map(own)),
      meshes: short(meshes.map(own)),
      shapes,
    },
    parts,
  );
}

/** 星门的光束，空间站周围的飞船灯流 */
export async function particlesFile({ still, bones }, { read, decodeSpots, log }) {
  const own = boneFrom(bones);
  const [parts, known, traffic] = [[], new Map(), []];
  const add = async (key, load) => {
    if (!known.has(key)) known.set(key, parts.push(await load()) - 1);
    return String(known.get(key));
  };
  const need = async (file) => {
    const body = await read(file);
    if (!body) throw new Error('not in the client resource list');
    return body;
  };
  for (const item of still.traffic) {
    try {
      const routes = await add(item.routes, () => need(item.routes));
      // 光点原来在模型文件里，解出来再存，浏览器不用下载解码器
      const spots = await add(`${item.spots}#${item.mesh}`, async () =>
        decodeSpots(await need(item.spots), item.mesh),
      );
      traffic.push({ ...own(item), routes, spots, mesh: 0 });
    } catch (error) {
      log(`traffic ${item.routes}: ${error instanceof Error ? error.message : error}`);
    }
  }
  if (still.beams.length + traffic.length === 0) return undefined;
  return joinFile({ beams: short(still.beams.map(own)), traffic: short(traffic) }, parts);
}
