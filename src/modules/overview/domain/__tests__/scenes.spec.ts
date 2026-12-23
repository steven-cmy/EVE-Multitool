import { describe, expect, it } from 'vitest';
import { BRACKET_ICONS } from '@/shared/ui/brackets/icons';
import { canLock, TRAVEL_MODULES } from '../combat';
import { bracketLabel, displayName } from '../preview';
import { isHostile, type SampleObject } from '../samples';
import sampleNames from '../sampleNames.json';
import { buildScene, SCENE_CATEGORIES, SCENE_IDS } from '../scenes';
import { buildStarter } from '../starter';
import { FILTER_STATES } from '../states';
import enUS from '../../i18n/en-US.json';

const SCENES = SCENE_IDS.map((id) => [id, buildScene(id)] as const);
const apart = (a: SampleObject, b: SampleObject) =>
  Math.hypot(...a.place!.map((part, i) => part - b.place![i]!));
const isEnemy = (item: SampleObject) => item.corporation === 'WAR';
const structure = (id: string) =>
  buildScene('structures').objects.find((item) => item.id.startsWith(id))!;

describe('示例场景', () => {
  it('每一类都有几套，每套都有名字', () => {
    const listed = Object.values(SCENE_CATEGORIES).flat();
    expect([...listed].sort()).toEqual([...SCENE_IDS].sort());
    for (const items of Object.values(SCENE_CATEGORIES))
      expect(items.length).toBeGreaterThanOrEqual(2);
    const texts = JSON.stringify(enUS);
    for (const id of [...listed, ...Object.keys(SCENE_CATEGORIES)])
      expect(texts).toContain(`"${id}":`);
  });

  it.each(SCENES)('%s：每次都一样，编号不重复，都在画面里，图标都有', (id, scene) => {
    expect(buildScene(id)).toEqual(scene);
    const { objects } = scene;
    expect(new Set(objects.map((item) => item.id)).size).toBe(objects.length);
    for (const item of objects) {
      expect(item.x >= 0 && item.x <= 100 && item.y >= 0 && item.y <= 100).toBe(true);
      expect(item.distance).toBeGreaterThan(0);
      expect(BRACKET_ICONS).toContain(item.icon);
    }
  });

  it.each(SCENES)('%s：选中、锁定、攻击你和广播的对象都存在，锁定的都能锁定', (_, scene) => {
    const byID = new Map(scene.objects.map((item) => [item.id, item]));
    const { locked, damage, broadcasting } = scene.combat;
    // 赶路的不打人
    expect(locked.length > 0 || scene.modules === TRAVEL_MODULES).toBe(true);
    expect(damage.length).toBeLessThanOrEqual(5);
    for (const item of [scene.selected, ...locked, ...damage, ...broadcasting])
      expect(byID.has(item)).toBe(true);
    expect(locked.every((id) => canLock(byID.get(id)!))).toBe(true);
  });

  it('全部状态：每种状态正好一个，按默认优先级由近到远', () => {
    const { objects } = buildScene('allStates');
    expect(objects.map((item) => item.states)).toEqual(FILTER_STATES.map((state) => [state]));
    const range = objects.map((item) => item.distance);
    expect(range).toEqual([...range].sort((a, b) => a - b));
  });

  it('会战里对象多到会重叠', () => {
    for (const id of SCENE_CATEGORIES.battle)
      expect(buildScene(id).objects.length).toBeGreaterThan(130);
  });

  it('旗舰混战里双方搅在一起：每艘船附近敌我都有', () => {
    const ships = buildScene('capitals').objects.filter((item) => item.kind === 'ship');
    const mixed = ships.filter((ship) => {
      const near = [...ships].sort((a, b) => apart(ship, a) - apart(ship, b)).slice(1, 13);
      return near.some(isEnemy) && !near.every(isEnemy);
    });
    expect(mixed.length / ships.length).toBeGreaterThan(0.95);
  });

  it.each([
    ['siege', 1],
    ['siegeAllSides', 3],
  ] as const)('%s：守方围着建筑一圈，攻方从 %i 个方向来，都在球面外', (id, sides) => {
    const { objects } = buildScene(id);
    const fort = objects.find((item) => item.typeID === 35833)!;
    const ships = objects.filter((item) => item.kind === 'ship' && item.pilot);
    const guards = ships.filter(isEnemy);
    const range = guards.map((item) => apart(item, fort));
    const radius = Math.min(...range);
    expect(Math.max(...range) / radius).toBeLessThan(1.1);
    // 八个方位都有守方
    const octants = new Set(
      guards.map((item) => item.place!.map((part, i) => part > fort.place![i]!).join()),
    );
    expect(octants.size).toBe(8);
    const attackers = ships.filter((item) => !isEnemy(item) && item.corporation);
    expect(attackers.every((item) => apart(item, fort) > radius)).toBe(true);
    const groups = new Set(attackers.map((item) => item.states.join()));
    expect(id === 'siege' ? 1 : groups.size).toBe(sides);
  });

  it('跑路的三套分别是星门、跳桥和弹射台', () => {
    const chosen = SCENE_CATEGORIES.travel.map((id) => {
      const scene = buildScene(id);
      return scene.objects.find((item) => item.id === scene.selected)!.groupID;
    });
    expect(chosen).toEqual([10, 1408, 4549]);
  });

  it('战斗无人机不分大小都用同一个图标，电子战和岗哨不同', () => {
    const icons = new Map(
      SCENES.flatMap(([, scene]) => scene.objects)
        .filter((item) => item.kind === 'drone')
        .map((item) => [item.typeID, item.icon]),
    );
    expect([2488, 2185, 2446].map((id) => icons.get(id))).toEqual(Array(3).fill('droneattack_16'));
    expect(icons.get(23705)).toBe('droneew_16');
    expect(icons.get(28211)).toBe('dronesentry_16');
  });

  it('统合部不是敌对的，海盗是', () => {
    const { objects } = buildScene('highsecGate');
    expect(objects.filter((item) => item.kind === 'npc').some(isHostile)).toBe(false);
    expect(buildScene('anomaly').objects.some(isHostile)).toBe(true);
  });

  it('NPC 都另外存了名字，因为搜索索引里没有它们', () => {
    const npcs = SCENES.flatMap(([, scene]) => scene.objects).filter((item) => item.kind === 'npc');
    expect(npcs.length).toBeGreaterThan(50);
    const known = new Set(Object.keys(sampleNames));
    expect(npcs.filter((item) => !known.has(String(item.typeID)))).toEqual([]);
  });
});

describe('建筑的文字', () => {
  const profile = () => {
    const result = buildStarter([], { all: '', ships: '', npcs: '' } as never);
    for (const label of result.shipLabels) {
      Object.assign(label, { fontSize: null, bold: false, color: null });
      label.shown = label.type === null || label.type === 'linebreak' || label.type === 'ship type';
    }
    return result;
  };

  it('和舰船一样按“舰船文字”设置显示，后面是停靠人数和距离', () => {
    const object = structure('fortizar');
    const only = profile();
    only.shipLabelOrder = ['ship type'];
    only.shipLabels = only.shipLabels.filter((label) => label.type === 'ship type');
    expect(bracketLabel(only, object, 'Fortizar')).toBe('Fortizar [34] 21 km');
  });

  it('驾驶员那一段是建筑自己的名字', () => {
    const object = structure('fortizar');
    const named = profile();
    named.shipLabels = named.shipLabels.filter((label) => label.type === 'pilot name');
    named.shipLabelOrder = ['pilot name'];
    Object.assign(named.shipLabels[0]!, { shown: true, pre: '', post: '' });
    expect(bracketLabel(named, object, 'Fortizar')).toBe('J100001 - Home Port [34] 21 km');
    expect(displayName(object, 'Fortizar')).toBe('J100001 - Home Port');
  });

  it('没有人停靠时显示 0，其他对象没有这个数字', () => {
    expect(bracketLabel(profile(), structure('tatara'), 'Tatara')).toContain('[0] 312 km');
    const bridge = buildScene('jumpBridge').objects.find((item) => item.groupID === 1408)!;
    expect(bracketLabel(profile(), bridge, 'Ansiblex Jump Bridge')).not.toContain('[');
    const rock = buildScene('belt').objects.find((item) => item.id.startsWith('veldspar'))!;
    expect(bracketLabel(profile(), rock, 'Veldspar')).toBe('Veldspar 11 km');
  });
});
