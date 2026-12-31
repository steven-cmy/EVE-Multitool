/** 实体列表的树：卫星在行星下面，两层都按到测距起点的距离排（纯函数） */
import { distance, type Vec3 } from '@/shared/orbit/camera';
import type { SystemBody } from './systemBodies';

export interface BodyLeaf {
  body: SystemBody;
  /** 到测距起点多少米 */
  meters: number;
}
export interface BodyNode extends BodyLeaf {
  moons: BodyLeaf[];
  /** 筛选到了里面的卫星，要展开 */
  open: boolean;
}

export function bodyTree(bodies: readonly SystemBody[], from: Vec3, query = ''): BodyNode[] {
  const text = query.trim().toLowerCase();
  const matches = ({ name, typeName }: SystemBody) =>
    !text || name.toLowerCase().includes(text) || typeName.toLowerCase().includes(text);
  const leaf = (body: SystemBody): BodyLeaf => ({ body, meters: distance(body.position, from) });
  const nearer = (a: BodyLeaf, b: BodyLeaf) => a.meters - b.meters;

  const planets = new Set(bodies.flatMap(({ id, kind }) => (kind === 'planet' ? [id] : [])));
  const moons = new Map<number, BodyLeaf[]>();
  // 行星隐藏了时，卫星留在第一层
  const top = bodies.filter((body) => {
    const planet = body.kind === 'moon' ? body.parentID : undefined;
    if (!planet || !planets.has(planet)) return true;
    moons.set(planet, [...(moons.get(planet) ?? []), leaf(body)]);
    return false;
  });
  return top
    .flatMap((body): BodyNode[] => {
      const all = (moons.get(body.id) ?? []).sort(nearer);
      const found = text ? all.filter((moon) => matches(moon.body)) : [];
      if (!found.length && !matches(body)) return [];
      return [{ ...leaf(body), moons: found.length ? found : all, open: found.length > 0 }];
    })
    .sort(nearer);
}
