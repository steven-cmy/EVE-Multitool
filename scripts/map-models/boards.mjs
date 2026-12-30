/** 牌子、海报、光片和光雾 → 地图用的文件。画法见 Boards.ts 和 AliveParts.ts */
import { boneFrom, withShapes } from './alive.mjs';
import { joinFile } from './container.mjs';
import { short } from './model.mjs';
import { unrollPosters } from './posters.mjs';

/** 星门的牌子；0 到 4 是舰船和建筑用的 */
const [FIRST_BOARD, LAST_BOARD] = [5, 16];
const ADVERTS = 'res:/texture/advertisement/';

const boardsIn = (hull, own) =>
  [...(hull.banners ?? []), ...(hull.bannerSets ?? []).flatMap((set) => set.banners ?? [])]
    .filter(({ usage }) => usage >= FIRST_BOARD && usage <= LAST_BOARD)
    .map(({ usage, position, rotation, scaling, boneIndex = -1 }) =>
      own({
        usage,
        position: position ?? [0, 0, 0],
        rotation: rotation ?? [0, 0, 0, 1],
        scaling: scaling ?? [1, 1, 1],
        ...(boneIndex >= 0 && { bone: boneIndex }),
      }),
    );

/** 每处海报的位置，和轮换的图片 */
async function postersIn(trees, stillOf, own, { read, has, decodeBlack, log }) {
  const load = async (path) => {
    const body = await read(path);
    return body && decodeBlack(body);
  };
  const posters = [];
  for (const place of trees.filter(({ event }) => event)) {
    try {
      // 会被改动，不能用别处也在用的那一棵
      const tree = await load(place.path);
      const sets = await unrollPosters(tree, load);
      const { meshes } = await stillOf([{ ...place, tree }]);
      const spots = meshes.filter(({ maps }) => maps?.[0]?.toLowerCase().startsWith(ADVERTS));
      if (spots.length !== sets.length) {
        throw new Error(`${spots.length} posters but ${sets.length} lists of images`);
      }
      for (const [i, { matrix, bone }] of spots.entries()) {
        const images = [];
        for (const image of sets[i]) if (await has(image)) images.push(image);
        if (images.length > 0) posters.push({ ...own({ matrix, bone }), images });
      }
    } catch (error) {
      log(`posters ${place.path}: ${error instanceof Error ? error.message : error}`);
    }
  }
  return posters;
}

export async function boardsFile({ hull, trees, stillOf, bones }, tools) {
  const own = boneFrom(bones);
  const boards = boardsIn(hull, own);
  const posters = await postersIn(trees, stillOf, own, tools);
  if (boards.length + posters.length === 0) return undefined;
  return joinFile({ boards: short(boards), posters: short(posters) });
}

/** 光片最多这么多，从最亮的留起：只有 Jita 和 as5 超过 */
const MOST_LAYERS = 200;
const lengths = (m) => [0, 4, 8].map((i) => Math.hypot(m[i], m[i + 1], m[i + 2]));
const brightness = ({ matrix, color }) => {
  const [a, b] = lengths(matrix).sort((x, y) => y - x);
  return a * b * Math.max(...color);
};

/** 光雾；空间站再加光片（星门的光片在 lights 里） */
export async function extrasFile({ still, gate, bones }, tools) {
  const own = boneFrom(bones);
  const layers = gate ? [] : still.meshes.filter(({ kind }) => kind === 'layers');
  const bright = layers.sort((a, b) => brightness(b) - brightness(a)).slice(0, MOST_LAYERS);
  const { meshes, shapes, parts } = await withShapes(
    [...bright, ...still.meshes.filter(({ kind }) => kind === 'haze')],
    tools,
  );
  if (meshes.length === 0) return undefined;
  return joinFile({ lights: [], flares: [], meshes: short(meshes.map(own)), shapes }, parts);
}
