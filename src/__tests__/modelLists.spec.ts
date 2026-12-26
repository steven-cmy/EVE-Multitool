// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { createModelsCollector } from '../../scripts/modelLists.mjs';
import { sourceIn } from '@/modules/items/ui/preview/lists';

const collect = () => {
  const collector = createModelsCollector();
  collector.addGroup({ groupID: 25, categoryID: 6, name: { en: 'Frigate' } });
  for (const typeID of [587, 588, 600]) {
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
  return collector.finish();
};

describe('3D 预览的静态清单', () => {
  const { types, recipes } = collect();

  it('小清单只有编号：有模型的物品，许可证对应的涂装', () => {
    expect(types).toEqual({ models: [587, 588], licenses: { 100: 1 } });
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
