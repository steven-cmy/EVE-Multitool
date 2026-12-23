import { describe, expect, it } from 'vitest';
import { BRACKET_ICONS } from '@/shared/ui/brackets/icons';
import { canLock } from '../combat';
import { bracketLabel, displayName } from '../preview';
import sampleNames from '../sampleNames.json';
import { buildScene, SCENE_CATEGORIES, SCENE_IDS } from '../scenes';
import { buildStarter } from '../starter';
import enUS from '../../i18n/en-US.json';

const SCENES = SCENE_IDS.map((id) => [id, buildScene(id)] as const);
const structure = (id: string) =>
  buildScene('structures').objects.find((item) => item.id.startsWith(id))!;

describe('示例场景', () => {
  it('每一类都有几套，每套都有名字', () => {
    const listed = Object.values(SCENE_CATEGORIES).flat();
    expect([...listed].sort()).toEqual([...SCENE_IDS].sort());
    for (const items of Object.values(SCENE_CATEGORIES))
      expect(items.length).toBeGreaterThanOrEqual(3);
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
    expect(locked.length).toBeGreaterThan(0);
    expect(damage.length).toBeLessThanOrEqual(5);
    for (const id of [scene.selected, ...locked, ...damage, ...broadcasting])
      expect(byID.has(id)).toBe(true);
    expect(locked.every((id) => canLock(byID.get(id)!))).toBe(true);
  });

  it('会战里对象多到会重叠', () => {
    for (const id of SCENE_CATEGORIES.battle)
      expect(buildScene(id).objects.length).toBeGreaterThan(130);
  });

  it('海盗和冬眠者都另外存了名字，因为搜索索引里没有它们', () => {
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
    const rock = buildScene('belt').objects.find((item) => item.id.startsWith('veldspar'))!;
    expect(bracketLabel(profile(), rock, 'Veldspar')).toBe('Veldspar 11 km');
  });
});
