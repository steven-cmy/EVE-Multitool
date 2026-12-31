type Names = Partial<Record<string, string>>;
interface Dogma {
  attributes: Map<number, number>;
  effects: Set<number>;
}
interface Drops {
  types?: number[];
  kinds?: number[];
}
interface Spawns {
  kinds?: { types: number[] }[];
  dungeons: Record<
    string,
    {
      groups: { rats: { types?: (number | number[])[]; drops?: Drops[] }[] }[];
      boxes?: { drops: Drops[] }[];
    }
  >;
}
export const ABILITIES: Record<string, Record<number, number[]>>;
export function readSpawns(): Spawns;
export function titlesOf(spawns: {
  dungeons: Record<string, { title?: string }>;
}): Map<number, string>;
/** 一种怪的数值，形状见 src/modules/dungeon/domain/spawns.ts 的 NpcStats */
export function npcStats(
  dogma: Dogma,
  sde: {
    effects: ReadonlyMap<number, object>;
    defaults: ReadonlyMap<number, number>;
    dogmaOf: (typeID: number) => Dogma | undefined;
  },
): object;
export function createNpcsCollector(spawns: Spawns): {
  addEffect(record: { effectID: number }): void;
  addAttribute(record: { attributeID: number; defaultValue: number }): void;
  addMarketGroup(record: { marketGroupID: number; parentGroupID?: number; name: Names }): void;
  addType(
    record: { typeID: number; groupID: number; marketGroupID?: number; name?: Names },
    category: number,
  ): void;
  addDogma(record: {
    typeID: number;
    dogmaAttributes?: { attributeID: number; value: number }[];
    dogmaEffects?: { effectID: number }[];
  }): void;
  finish(): {
    npcs: Record<number, object>;
    names: Record<number, Names>;
    sections: [Names, number[]][];
  };
};
