// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { createModelsCollector, wrecksIn } from '../../scripts/modelLists.mjs';
import { positionIn, sourceIn, wreckIn } from '@/modules/items/ui/preview/lists';

const collect = (options?: Parameters<ReturnType<typeof createModelsCollector>['finish']>[0]) => {
  const collector = createModelsCollector();
  collector.addGroup({ groupID: 25, categoryID: 6, name: { en: 'Frigate' } });
  collector.addGroup({ groupID: 186, categoryID: 2, name: { en: 'Wreck' } });
  collector.addType({ typeID: 700, groupID: 186, graphicID: 3, name: { en: 'Frigate Wreck' } });
  for (const typeID of [588, 587, 600]) {
    collector.addType({
      typeID,
      groupID: 25,
      graphicID: typeID === 600 ? 2 : 1,
      published: true,
      name: { en: `Ship ${typeID}` },
    });
  }
  collector.add('graphics', {
    graphicID: 1,
    sofHullName: 'h',
    sofFactionName: 'f',
    sofRaceName: 'r',
  });
  collector.add('graphics', {
    graphicID: 3,
    sofHullName: 'h_wreck',
    sofFactionName: 'f',
    sofRaceName: 'r',
  });
  collector.add('graphics', { graphicID: 2, graphicFile: 'res:/dx9/scene/universe/m01_cube.red' });
  collector.add('mapRegions', { regionID: 1, nebulaID: 2, name: { en: 'Domain' } });
  collector.add('graphicMaterialSets', { materialSetID: 9, sofFactionName: 'worn' });
  collector.add('skinMaterials', {
    skinMaterialID: 3,
    materialSetID: 9,
    displayName: { en: 'Red' },
  });
  for (const [skinID, types] of [
    [1, [587, 588]],
    [2, [587]],
  ]) {
    collector.add('skins', { skinID, skinMaterialID: 3, types, visibleTranquility: true });
  }
  collector.add('skinLicenses', { licenseTypeID: 100, skinID: 1 });
  return collector.finish(options);
};

describe('3D 预览的静态清单', () => {
  const wreckTable = new Map([
    [587, 700],
    [588, 700],
  ]);
  const { types, recipes } = collect({ wreckTable });

  it('小清单只有编号：有模型的物品，许可证对应的涂装', () => {
    expect(types).toEqual({ ids: [587, 1, 112], licenses: { 100: 1 } });
    expect([587, 588, 600, 700].map((id) => positionIn(types.ids, id))).toEqual([
      0,
      1,
      undefined,
      2,
    ]);
  });

  it('外观相同的物品只占一行', () => {
    expect(recipes.models).toEqual([0, 0, 1]);
    expect(recipes.sources).toHaveLength(2);
  });

  it('物品对应的残骸能从清单还原；没读到对应表时沿用', () => {
    expect(recipes.wreckNames).toEqual([[700, { en: 'Frigate Wreck' }]]);
    expect(wreckIn(recipes, 588)).toEqual({ id: 700, name: { en: 'Frigate Wreck' } });
    expect(wreckIn(recipes, 700)).toBeUndefined();
    const previousWrecks = wrecksIn(recipes);
    expect(previousWrecks).toEqual({ 587: 700, 588: 700 });
    expect(collect({ previousWrecks }).recipes.wrecks).toEqual(recipes.wrecks);
    expect(wrecksIn({})).toEqual({});
    expect(collect().recipes.wrecks).toEqual({ ids: [], at: [] });
  });

  it('同名同样子的涂装只存一份；共用涂装的船带上名称', () => {
    expect(recipes.names).toEqual([{ en: 'Red' }]);
    expect(recipes.looks).toHaveLength(1);
    expect(Object.keys(recipes.ships)).toEqual(['587', '588']);
    expect(recipes.skies).toEqual({ m01: [{ en: 'Domain' }] });
  });

  it('页面读出来的配方带着这艘船能换的涂装', () => {
    const file = { release: 'x', ...recipes };
    const source = sourceIn(file, 587)!;
    expect(source).toMatchObject({ hull: 'h', faction: 'f', race: 'r' });
    expect(source.skins.map(({ id, name, look }) => [id, name.en, look.faction])).toEqual([
      [1, 'Red', 'worn'],
      [2, 'Red', 'worn'],
    ]);
    expect(sourceIn(file, 588)!.skins).toHaveLength(1);
    expect(sourceIn(file, 600)).toBeUndefined();
  });
});
