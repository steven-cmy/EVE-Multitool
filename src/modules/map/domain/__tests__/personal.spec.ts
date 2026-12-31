import { describe, expect, it } from 'vitest';
import { buildMapCharacter } from '../../../../../scripts/mapCharacter.mjs';
import type { MapSystem } from '@/shared/route/types';
import { SOCIAL_SKILLS } from '@/shared/standing/agentAccess';
import { assetLocations, mergeHoldings, type AssetLike } from '../holdings';
import {
  availableAgents,
  cargoTypes,
  corporationAsset,
  illegalCargo,
  scanRange,
  standingTo,
} from '../personal';

const system = (id: number, x: number, security = 1, factionID = 500001) =>
  [id, { id, position: [x, 0, 0], security, factionID } as unknown as MapSystem] as const;
const asset = (
  item_id: number,
  location_id: number,
  location_type: string,
  location_flag: string,
  type_id = 1,
): AssetLike & { type_id: number } => ({
  item_id,
  location_id,
  location_type,
  location_flag,
  type_id,
});

describe('行星扫描范围', () => {
  const systems = new Map([
    system(30000001, 0),
    system(30000002, 4),
    system(30000003, 6),
    system(31000001, 1),
  ]);
  const reach = (here: number, level: number) => [...scanRange(systems, here, level).keys()];
  it('三级能扫描 5 光年，没有技能只有所在星系，虫洞不按距离算', () => {
    expect(reach(30000001, 3)).toEqual([30000001, 30000002]);
    expect(reach(30000001, 0)).toEqual([30000001]);
    expect(reach(31000001, 5)).toEqual([31000001]);
  });
});

describe('货物违禁', () => {
  it('舰船里和容器里的都算，按势力和安全等级判断', () => {
    const cargo = cargoTypes(
      [
        asset(3, 2, 'item', 'Unlocked', 20),
        asset(2, 9, 'item', 'Cargo', 10),
        asset(4, 8, 'item', 'Cargo', 30),
      ],
      9,
    );
    expect([...cargo].sort()).toEqual([10, 20]);
    const systems = new Map([system(1, 0, 0.9), system(2, 0, 0.3), system(3, 0, 0.9, 500002)]);
    expect(
      illegalCargo(systems, cargo, [
        [20, 500001, 0.4, 1.1],
        [30, 500002, -1, 1.1],
      ]),
    ).toEqual(new Map([[1, 1]]));
  });
});

describe('按声望', () => {
  const of = standingTo(
    { corporationID: 1, allianceID: 2 },
    [
      [{ contact_id: 50, standing: -10 }],
      [
        { contact_id: 50, standing: 5 },
        { contact_id: 60, standing: 5 },
      ],
    ],
    new Map([[500001, 3.2]]),
  );
  it('个人联系人优先，自己的联盟是 10，没有记录是 0，没人占有的没有值', () => {
    expect(of({ factionID: 0, allianceID: 50 })).toBe(-10);
    expect(of({ factionID: 0, allianceID: 60 })).toBe(5);
    expect(of({ factionID: 0, allianceID: 2 })).toBe(10);
    expect(of({ factionID: 0, allianceID: 70 })).toBe(0);
    expect(of({ factionID: 500001 })).toBe(3.2);
    expect(of({ factionID: 0 })).toBeUndefined();
  });
  it('几个角色取最低的', () => {
    const result = (value: number) => ({
      systems: new Map([[1, value]]),
      unplaced: 0,
      updatedAt: 0,
    });
    const all = mergeHoldings(
      new Map([
        [1, result(5)],
        [2, result(-3)],
      ]),
      Math.min,
    );
    expect(all.get(1)?.total).toBe(-3);
  });
});

describe('可用的代理人', () => {
  const index = {
    agents: [
      [1, 100, 1, 11],
      [2, 100, 3, 12, 13],
      [3, 100, 4, 14],
    ],
    corporations: [[100, 500001]] as [number, number][],
    contraband: [],
  };
  const none = () => 0;
  const find = (standings: [number, number][], skill: (id: number) => number = none) =>
    availableAgents(index, new Map(standings), skill);
  it('没有声望时只有一级；军团或势力达到要求即可，关系学有加成', () => {
    expect(find([])).toEqual(new Map([[1, 1]]));
    expect(find([[100, 3]])).toEqual(
      new Map([
        [1, 1],
        [2, 2],
      ]),
    );
    // 4.0 + 6 × 4% × 5 = 5.2
    const connections = (id: number) => (id === SOCIAL_SKILLS.connections ? 5 : 0);
    expect(find([[500001, 4]], connections).get(3)).toBe(1);
  });
  it('有一个不高于 -2 时只剩一级', () => {
    expect(
      find([
        [100, 8],
        [500001, -2.5],
      ]),
    ).toEqual(new Map([[1, 1]]));
    expect(find([[11, -3]])).toEqual(new Map([[1, 1]]));
  });
});

describe('军团资产', () => {
  const STRUCTURE = 1_040_000_000_001;
  const rows = [
    asset(1, 60000004, 'station', 'OfficeFolder'),
    asset(2, 1, 'item', 'CorpSAG1'),
    asset(3, STRUCTURE, 'item', 'OfficeFolder'),
    asset(4, 30000142, 'solar_system', 'AutoFit'),
    asset(5, 60000004, 'station', 'CorpDeliveries'),
    asset(6, 2004, 'other', 'AssetSafety'),
  ];
  const places = (kind: keyof typeof corporationAsset) => [
    ...assetLocations(rows, undefined, corporationAsset[kind]).locations,
  ];
  it('按分类挑出，建筑里的办公室也能定位', () => {
    expect(places('offices')).toEqual([
      [60000004, 1],
      [STRUCTURE, 1],
    ]);
    expect(places('property')).toEqual([[30000142, 1]]);
    expect(places('deliveries')).toEqual([[60000004, 1]]);
    expect(places('wraps')).toEqual([[2004, 1]]);
  });
  it('同一军团的几个角色只算一次', () => {
    const result = {
      systems: new Map([[1, 4]]),
      unplaced: 0,
      updatedAt: 0,
      corporationID: 98000001,
    };
    expect(
      mergeHoldings(
        new Map([
          [1, result],
          [2, result],
        ]),
      ).get(1)?.total,
    ).toBe(4);
  });
});

it('索引只收普通任务代理人，太空中的用自己的星系', () => {
  const agent = (characterID: number, agentTypeID: number, locationID?: number) => ({
    characterID,
    corporationID: 100,
    locationID,
    agent: { agentTypeID, level: 2 },
  });
  const built = buildMapCharacter({
    characters: [agent(11, 2, 60000001), agent(12, 2), agent(13, 4, 60000001)],
    agentsInSpace: [{ agentID: 12, solarSystemID: 30000009 }],
    stations: [{ stationID: 60000001, solarSystemID: 30000001 }],
    corporationFaction: new Map([[100, 500001]]),
    contraband: [
      { typeID: 5, factions: [{ factionID: 500001, confiscateMinSec: 0.4, attackMinSec: 1.1 }] },
    ],
  });
  expect(built).toEqual({
    agents: [
      [30000001, 100, 2, 11],
      [30000009, 100, 2, 12],
    ],
    corporations: [[100, 500001]],
    contraband: [[5, 500001, 0.4, 1.1]],
  });
});
