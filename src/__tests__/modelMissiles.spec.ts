import { describe, expect, it } from 'vitest';
import { loadedIn, missileFile, stand } from '../../scripts/model-preview/missiles.mjs';
import { buildModels } from '../../scripts/model-preview/models.mjs';

/** 一个三角形，另有一个用不到的顶点；弹头朝 +z */
const triangle = () => {
  const floats = Float32Array.from([
    ...[9, 9, 9, 0, 1, 2, 2, 1, 2, 1, 1, 6],
    ...Array.from({ length: 4 }, () => [0, 0, 1]).flat(),
    ...Array.from({ length: 4 }, () => [1, 0, 0, 1]).flat(),
    ...[0, 0, 0.1, 0.1, 0.2, 0.2, 0.3, 0.3],
    ...[5, 5, 5, 5],
  ]);
  const data = new Uint8Array(floats.byteLength + 12);
  data.set(new Uint8Array(floats.buffer));
  data.set(new Uint8Array(Uint32Array.of(1, 2, 3).buffer), floats.byteLength);
  return { data, info: { vertices: 4, indices: 3, areas: [{ start: 0, count: 1 }] } };
};

describe('导弹和炸弹', () => {
  it('从命中效果找到同一个目录里的弹体', () => {
    expect(missileFile('res:/dx9/model/turret/launcher/heavy/heavy_impact_nova.red')).toBe(
      'res:/dx9/model/turret/launcher/heavy/heavy_missile',
    );
    expect(missileFile('res:/dx9/model/turret/launcher/holiday/who_event_01b.red')).toBeUndefined();
    expect(missileFile('res:/dx9/model/turret/launcher/heavy/heavy_t1.red')).toBeUndefined();
    expect(missileFile(undefined)).toBeUndefined();
  });

  it('只有弹药算，没有弹体的弹药没有预览', () => {
    const models = buildModels({
      groups: [
        { groupID: 1, categoryID: 8 },
        { groupID: 2, categoryID: 7 },
      ],
      graphics: [
        { graphicID: 1, graphicFile: 'res:/dx9/model/turret/launcher/bomb/bomb_impact_nova.red' },
      ],
      types: [
        { typeID: 1, groupID: 1, graphicID: 1, published: true, name: {} },
        { typeID: 2, groupID: 2, graphicID: 1, published: true, name: {} },
        { typeID: 3, groupID: 1, published: true, name: {} },
      ],
    });
    expect([...models.keys()]).toEqual([1]);
    expect(models.get(1)).toMatchObject({ hull: '', race: 'generic' });
  });

  it('发射器里装着完整的炸弹和鱼雷、巡航导弹的前段，其他的没有', () => {
    const at = (name: string) => loadedIn(`res:/dx9/model/turret/launcher/${name}/${name}_missile`);
    expect(at('bomb')).toEqual({ bone: 'Bomb1', nose: 'z' });
    expect(at('citadeltorpedo')?.nose).toBe('y');
    expect(at('rocket')).toBeUndefined();
  });

  it('竖放在地面上，弹头朝上，去掉用不到的顶点', () => {
    const { data, info } = stand(triangle(), 'z', { length: 2, width: 1 });
    expect(info.vertices).toBe(3);
    const floats = new Float32Array(data.buffer, 0, 3 * 13);
    // 长度从 4 放大到 8，底部在 0，左右居中
    expect(Array.from(floats.slice(0, 9))).toEqual([-1, 0, 0, 1, 0, 0, 0, 8, 0]);
    expect(Array.from(floats.slice(9, 12))).toEqual([0, 1, -0]);
    expect(Array.from(new Uint32Array(data.buffer, 3 * 13 * 4))).toEqual([0, 1, 2]);
  });
});
