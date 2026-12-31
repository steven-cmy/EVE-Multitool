// @vitest-environment node
/** 系内地图的模型：二进制格式，选哪一级，动画第一格的姿势 */
import { describe, expect, it } from 'vitest';
import { joinFile, splitFile } from '../../scripts/map-models/container.mjs';
import { pickLevels, pickRock, restOf } from '../../scripts/map-models/model.mjs';
import { packMesh, unpackMesh } from '../../scripts/map-models/packed.mjs';

/** mulberry32 */
function random(seed: number) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function meshOf(vertices: number, triangles: number) {
  const next = random(7);
  const direction = () => {
    const v = [next() - 0.5, next() - 0.5, next() - 0.5];
    const long = Math.hypot(...v);
    return v.map((n) => n / long);
  };
  const many = <T>(size: number, make: (i: number) => T) =>
    Array.from({ length: size }, (_, i) => make(i));
  return {
    position: Float32Array.from(many(vertices * 3, () => next() * 5000 - 2000)),
    normal: Float32Array.from(many(vertices, direction).flat()),
    tangent: Float32Array.from(many(vertices, (i) => [...direction(), i % 3 ? 1 : -1]).flat()),
    uv: Float32Array.from(many(vertices * 2, () => next() * 3 - 1)),
    bone: Uint32Array.from(many(vertices, () => Math.floor(next() * 256))),
    indices: Uint32Array.from(many(triangles * 3, () => Math.floor(next() * vertices))),
  };
}

describe('网格来回一遍', () => {
  it('随机网格：索引完全一致，位置误差不超过边长的 1/65535', () => {
    const mesh = meshOf(900, 3000);
    const { head, body } = packMesh(mesh);
    const back = unpackMesh(JSON.parse(JSON.stringify(head)), body);
    expect(back.indices).toHaveLength(mesh.indices.length);
    // 顶点重排过，按三角形的每个角对照
    const pair = new Map<number, number>();
    mesh.indices.forEach((from, i) => {
      const to = back.indices[i]!;
      expect(pair.get(from) ?? to).toBe(to);
      pair.set(from, to);
    });
    expect(new Set(pair.values()).size).toBe(pair.size);
    const worst = [0, 0, 0];
    let turned = 0;
    for (const [from, to] of pair) {
      for (let k = 0; k < 3; k++) {
        worst[k] = Math.max(
          worst[k]!,
          Math.abs(back.position[to * 3 + k]! - mesh.position[from * 3 + k]!),
        );
      }
      const dot = [0, 1, 2].reduce(
        (sum, k) => sum + back.normal[to * 3 + k]! * mesh.normal[from * 3 + k]!,
        0,
      );
      turned = Math.max(turned, Math.acos(Math.min(1, dot)));
      expect(back.tangent[to * 4 + 3]).toBe(mesh.tangent[from * 4 + 3]);
      expect(back.bone![to]).toBe(mesh.bone[from]);
    }
    head.position.forEach(([low, high], k) =>
      expect(worst[k]).toBeLessThanOrEqual((high - low) / 65535),
    );
    expect((turned * 180) / Math.PI).toBeLessThan(1);
  });

  it('骨骼编号超过一个字节时抛错', () => {
    const mesh = meshOf(3, 1);
    mesh.indices.set([0, 1, 2]);
    mesh.bone.set([0, 1, 256]);
    expect(() => packMesh(mesh)).toThrow('256 bones');
  });

  it('法线朝正下方、贴图坐标全相同、没有骨骼', () => {
    const { head, body } = packMesh({
      position: Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0),
      normal: Float32Array.of(0, 0, -1, 0, 0, -1, 0, -1, 0),
      tangent: Float32Array.of(1, 0, 0, 1, 1, 0, 0, -1, 1, 0, 0, 1),
      uv: new Float32Array(6).fill(0.25),
      indices: Uint32Array.of(0, 1, 2),
    });
    const back = unpackMesh(head, body);
    expect([...back.normal].map((v) => Math.round(v) + 0)).toEqual([0, 0, -1, 0, 0, -1, 0, -1, 0]);
    expect([...back.uv]).toEqual(new Array(6).fill(0.25));
    expect(back.bone).toBeUndefined();
  });
});

it('文件：头和几段二进制原样取回，长度不是 4 的倍数也行', () => {
  const file = joinFile({ name: '星门' }, [Uint8Array.of(1, 2, 3), Float32Array.of(1.5, -2)]);
  // 从别的数据中间截出来的
  const inside = new Uint8Array(file.length + 1);
  inside.set(file, 1);
  const { head, parts } = splitFile<{ name: string }>(inside.subarray(1));
  expect(head).toEqual({ name: '星门' });
  expect([...parts[0]!]).toEqual([1, 2, 3]);
  expect([...new Float32Array(parts[1]!.buffer)]).toEqual([1.5, -2]);
});

describe('选哪一级', () => {
  const levels = (...rows: [lod: number, triangles: number][]) =>
    rows.map(([lod, triangles]) => ({ lod, triangles }));

  it('中等的是第一个不超过 160 的', () => {
    const list = levels([Infinity, 40000], [320, 30000], [160, 20000], [80, 3000]);
    expect(pickLevels(list)).toEqual({ high: 0, mid: 2 });
    expect(pickRock(list)).toBe(3);
  });

  it('都超过 160 的选最粗的一级', () => {
    expect(pickLevels(levels([Infinity, 900], [640, 700], [320, 500])).mid).toBe(2);
  });

  it('80 以下的放大了有洞，不用；只有这一级时才用', () => {
    expect(pickLevels(levels([Infinity, 900], [320, 500], [10, 100])).mid).toBe(1);
    // 跨学科研究协会的空间站
    const huge = levels([Infinity, 543663], [640, 236760], [160, 166639], [10, 67486]);
    expect(pickLevels(huge)).toEqual({ high: 2, mid: 2 });
    expect(pickLevels(levels([Infinity, 500000], [160, 180000], [10, 67486])).high).toBe(1);
    expect(pickLevels(levels([10, 67486]))).toEqual({ high: 0, mid: 0 });
  });

  it('三角形太多的，精细的也往下选', () => {
    expect(pickLevels(levels([Infinity, 200000], [320, 170000], [100, 9]))).toEqual({
      high: 1,
      mid: 2,
    });
    expect(pickLevels(levels([Infinity, 200000], [160, 180000], [80, 90])).high).toBe(2);
    expect(pickLevels(levels([Infinity, 200000], [160, 180000], [80, 90])).mid).toBe(2);
  });
});

describe('骨骼的姿势', () => {
  const still = [0, 0, 0, 0, 0, 0, 1, 1, 1, 1];
  const rig = (clips: Record<string, number[][][]>) => ({
    info: {
      bones: [
        { parent: -1, position: [1, 0, 0], rotation: [0, 0, 0, 1] },
        { parent: 0, position: [0, 2, 0], rotation: [0, 0, 0, 1], scale: [2, 2, 2] },
      ],
      bindings: [1],
      clips: Object.fromEntries(
        Object.entries(clips).map(([name, tracks]) => [
          name,
          { duration: 60, tracks: tracks.map((f, bone) => ({ bone, frames: f.length })) },
        ]),
      ),
    },
    data: Float32Array.from(Object.values(clips).flat(3)),
  });

  it('换成平时那段的第一格，没写的逆矩阵按原来的姿势算', () => {
    const { bones, motion } = restOf(rig({ warp: [[still]], normal: [[[9, ...still.slice(1)]]] }));
    expect(bones[0]!.position).toEqual([9, 0, 0]);
    // 第二根没变形时在 (1, 2, 0)，放大 2 倍
    expect(bones[1]!.inverse.map((v) => v + 0)).toEqual([
      0.5, 0, 0, 0, 0, 0.5, 0, 0, 0, 0, 0.5, 0, -0.5, -1, 0, 1,
    ]);
    // 一动不动的没有动画文件
    expect(motion).toBeUndefined();
  });

  it('只留会动的，最多 601 格，首尾不变', () => {
    const frames = Array.from({ length: 1501 }, (_, i) => [i, ...still.slice(1)]);
    const { head, parts } = splitFile<{
      clips: { normal: { duration: number; tracks: object[] } };
    }>(restOf(rig({ normal: [frames, [still]] })).motion!);
    expect(head.clips.normal).toEqual({ duration: 60, tracks: [{ bone: 0, frames: 601 }] });
    const values = new Float32Array(parts[0]!.buffer);
    expect([values[0], values[10], values[6000]]).toEqual([0, 2.5, 1500]);
  });
});
