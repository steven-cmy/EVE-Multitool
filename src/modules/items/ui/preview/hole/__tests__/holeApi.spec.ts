import { expect, it } from 'vitest';
import { filesOf, HALOS, skyFile } from '../holeApi';

it('天空文件的位置和名字', () => {
  expect(skyFile('a01', 'refl')).toBe('res:/dx9/scene/universe/a01_cube_refl.dds');
  expect(skyFile('wormhole_class_03', 'lowdetail')).toBe(
    'res:/dx9/scene/wormholes/wormhole_class_03_cube_lowdetail.dds',
  );
  // 13 级和席拉共用的那张没有 _cube
  expect(skyFile('wormhole_class_00', 'refl')).toBe(
    'res:/dx9/scene/wormholes/wormhole_class_00_refl.dds',
  );
});

it('看对面的天空不下载虫洞的模型', () => {
  const look = { sky: 'a01', size: 'xl', mass: 0, age: 0 } as const;
  expect(filesOf({ ...look, through: true })).toEqual({
    meshes: [],
    maps: [skyFile('a01', 'lowdetail')],
  });
  const hole = filesOf({ ...look, through: false });
  expect(hole.meshes).toContain(HALOS.xl.mesh);
  expect(hole.maps).toContain(skyFile('a01', 'refl'));
});
