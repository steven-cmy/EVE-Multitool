// @vitest-environment node
/** 灯光、光束和灯流的打包：骨骼编号换成骨架里的，用到的形状一起带上 */
import { expect, it, vi } from 'vitest';
import {
  boneFrom,
  lightsFile,
  type LightsHead,
  particlesFile,
  type ParticlesHead,
} from '../../scripts/map-models/alive.mjs';
import { splitFile } from '../../scripts/map-models/container.mjs';
import { unpackMesh } from '../../scripts/map-models/packed.mjs';

const read = vi.fn(async (name: string) =>
  name.includes('missing') ? undefined : Uint8Array.of(name.length),
);
const tools = {
  read,
  log: vi.fn(),
  effectMeshOf: (body: Uint8Array) => ({
    position: Float32Array.of(0, 0, 0, body[0]!, 0, 0, 0, 1, 0),
    normal: Float32Array.of(0, 0, 1, 0, 0, 1, 0, 0, 1),
    tangent: Float32Array.of(1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1),
    uv: new Float32Array(6),
    indices: Uint32Array.of(0, 1, 2),
    areas: [{ start: 0, count: 1 }],
  }),
  decodeSpots: () => new Uint8Array(Float32Array.of(1, 2, 3, 4, 5, 6, 7, 8).buffer),
};
const panel = (kind: string, geometry: string | null) => ({ kind, geometry, mesh: 2 });
const empty = { flares: [], meshes: [], beams: [], traffic: [] };
type Source = Parameters<typeof lightsFile>[0];

it('同一根骨骼在两级网格里编号不同，灯按骨架里的编号跟着它', () => {
  const [high, mid] = [
    [4, 7, 9],
    [9, 4],
  ];
  const own = boneFrom(high);
  const lamp = own({ bone: 2 });
  expect(lamp).toEqual({ bone: 9 });
  expect(mid.indexOf(lamp.bone)).toBe(0);
  // 没写的、超出范围的不动
  expect(own({ position: 1 } as { bone?: number })).toEqual({ position: 1 });
  expect(own({ bone: 8 })).toEqual({});
});

it('星门带核心的面片，相同的形状只存一份；空间站只有灯和光斑', async () => {
  const still = {
    ...empty,
    flares: [{ bone: 0, position: [1.23456789, 0, 0] }],
    meshes: [
      panel('layers', 'a.gr2'),
      panel('flipbook', 'a.gr2'),
      panel('layers', null),
      panel('layers', 'missing.gr2'),
      panel('haze', null),
    ],
  };
  const source = { lights: [{ bone: 1 }], still, bones: [5, 6] } as unknown as Source;
  const gate = splitFile<LightsHead>((await lightsFile({ ...source, gate: true }, tools))!);
  expect(gate.head.lights).toEqual([{ bone: 6 }]);
  expect(gate.head.flares).toEqual([{ bone: 5, position: [1.2346, 0, 0] }]);
  expect(gate.head.meshes.map(({ kind, geometry, mesh }) => [kind, geometry, mesh])).toEqual([
    ['layers', '0', 0],
    ['flipbook', '0', 0],
    ['layers', null, 2],
  ]);
  expect(gate.parts).toHaveLength(1);
  expect(unpackMesh(gate.head.shapes[0]!, gate.parts[0]!).position[0]).toBeCloseTo(0);
  expect(tools.log).toHaveBeenCalledTimes(1);

  const station = splitFile<LightsHead>((await lightsFile({ ...source, gate: false }, tools))!);
  expect(station.head.meshes).toEqual([]);
  expect(await lightsFile({ lights: [], still: empty, gate: false }, tools)).toBeUndefined();
});

it('灯流的路线和光点只存一份；没有的不写文件', async () => {
  const lane = { routes: 'r.dds', spots: 's.gr2', mesh: 1 };
  const still = { ...empty, traffic: [lane, lane, { ...lane, mesh: 3 }] } as unknown as Source;
  const made = await particlesFile({ still } as never, tools);
  const { head, parts } = splitFile<ParticlesHead>(made!);
  expect(head.traffic.map(({ routes, spots }) => [routes, spots])).toEqual([
    ['0', '1'],
    ['0', '1'],
    ['0', '2'],
  ]);
  expect([...new Float32Array(parts[1]!.buffer)]).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  expect(await particlesFile({ still: empty }, tools)).toBeUndefined();
});
