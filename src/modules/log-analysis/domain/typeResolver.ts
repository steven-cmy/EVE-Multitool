import { findTypeByExactName, getTypeDogma } from '@/core/sde';
import { structureCapsFromDogma, type DogmaLike, type StructureCaps } from './structureCaps';

/** 名称与属性查询，走核心的 SDE 缓存；测试里换成假实现。 */
export interface TypeResolver {
  typeIdByName(name: string): Promise<number | undefined>;
  dogma(typeId: number): Promise<DogmaLike | undefined>;
}

export const sdeResolver: TypeResolver = {
  typeIdByName: (name) => findTypeByExactName(name),
  dogma: (id) => getTypeDogma(id),
};

/** 舰船/建筑英文名 → 伤害上限；不是建筑或查不到返回 undefined。结果按名字缓存。 */
export function createCapsLookup(resolver: TypeResolver = sdeResolver) {
  const cache = new Map<string, Promise<StructureCaps | undefined>>();
  return (shipName: string): Promise<StructureCaps | undefined> => {
    let p = cache.get(shipName);
    if (!p) {
      p = (async () => {
        const id = await resolver.typeIdByName(shipName);
        return id === undefined ? undefined : structureCapsFromDogma(await resolver.dogma(id));
      })();
      cache.set(shipName, p);
    }
    return p;
  };
}
