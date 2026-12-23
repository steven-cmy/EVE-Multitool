import { describe, expect, it } from 'vitest';
import { engineeringKind, hangarLocations, materialStock, ownerFromSetups, parseOwner, reactionKind, siteSupports, type StockRow } from '../site';

let next = 1;
const row = (type_id: number, location_id: number, location_flag: string, extra: Partial<StockRow> = {}): StockRow => ({
  item_id: next++,
  type_id,
  quantity: 10,
  location_id,
  location_flag,
  is_singleton: false,
  ...extra,
});
const JITA = 60003760;
const OTHER = 60008494;

describe('materialStock', () => {
  const can = row(3293, JITA, 'Hangar', { quantity: 1, is_singleton: true });
  const ship = row(587, JITA, 'Hangar', { quantity: 1, is_singleton: true });
  const canInShip = row(3293, ship.item_id, 'Cargo', { quantity: 1, is_singleton: true });
  const rows = [
    row(34, JITA, 'Hangar'),
    row(34, OTHER, 'Hangar', { quantity: 7 }),
    can,
    row(34, can.item_id, 'Unlocked', { quantity: 5 }),
    row(35, can.item_id, 'Locked', { quantity: 3 }),
    ship,
    row(34, ship.item_id, 'Cargo', { quantity: 1000 }),
    canInShip,
    row(35, canInShip.item_id, 'Unlocked', { quantity: 1000 }),
    row(34, JITA, 'Deliveries', { quantity: 1000 }),
  ];

  it('选了地点只算那里的机库和货柜，不算舰船货舱和交付区', () => {
    expect(materialStock(rows, JITA)).toEqual({ 34: 15, 35: 3 });
    expect(materialStock(rows, OTHER)).toEqual({ 34: 7 });
    expect(materialStock(rows, 1)).toEqual({});
  });

  it('所有位置：各地点相加，仍不含舰船货舱', () => {
    expect(materialStock(rows)).toEqual({ 34: 22, 35: 3 });
  });

  it('打包的船能当材料，组装过的不能', () => {
    expect(materialStock([row(587, JITA, 'Hangar', { quantity: 2 }), ship], JITA)).toEqual({ 587: 2 });
  });

  it('列出有机库物品的地点', () => {
    expect([...hangarLocations(rows)]).toEqual([[JITA, 3], [OTHER, 1]]);
  });
});

describe('地点能做什么', () => {
  it('按建筑类型取加成；没有加成的建筑按 npc', () => {
    expect(engineeringKind(35826)).toBe('azbel');
    expect(engineeringKind(1529)).toBe('npc');
    expect(engineeringKind(35832)).toBe('npc');
    expect(reactionKind(35836)).toBe('tatara');
    expect(reactionKind(35826)).toBeUndefined();
  });

  it('NPC 空间站和工程复合体不能选作反应地点', () => {
    expect(siteSupports('reaction', { id: JITA, name: '', systemId: 1, typeId: 35835 })).toBe(false);
    expect(siteSupports('reaction', { id: 1.1e12, name: '', systemId: 1, typeId: 35826 })).toBe(false);
    expect(siteSupports('reaction', { id: 1.1e12, name: '', systemId: 1, typeId: 35835 })).toBe(true);
  });
});

describe('parseOwner', () => {
  const base = ownerFromSetups(
    { structure: 'azbel', systemId: 30002187, taxPercent: 1, rigs: [37166] },
    { structure: 'athanor', systemId: 30000186, taxPercent: 2.5, rigs: [] },
  );

  it('从原来的设置带过来：改过的税和改装件算手填，默认值不算', () => {
    expect(base.sites.engineering).toEqual({ systemId: 30002187, typeId: 35826 });
    expect(base.manual).toEqual({ '30002187:35826': { taxPercent: 1, rigs: [37166] } });
  });

  it('坏数据丢掉，不合适的反应地点用默认的', () => {
    expect(parseOwner(null, base)).toEqual(base);
    const owner = parseOwner(
      {
        sites: { engineering: { id: JITA, name: 'Jita', systemId: 30000142 }, reaction: { id: JITA, systemId: 30000142 } },
        manual: { [JITA]: { taxPercent: -3, rigs: [1, 'x', 2, 2, 3, 4] } },
        stockScope: 'all',
      },
      base,
    );
    expect(owner.sites.engineering).toMatchObject({ id: JITA, name: 'Jita', systemId: 30000142 });
    expect(owner.sites.reaction).toEqual(base.sites.reaction);
    expect(owner.manual).toEqual({ [JITA]: { rigs: [1, 2, 3] } });
    expect(owner.stockScope).toBe('all');
  });
});
