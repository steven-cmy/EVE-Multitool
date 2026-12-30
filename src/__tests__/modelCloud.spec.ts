import { deflateSync } from 'node:zlib';
import { expect, it } from 'vitest';
import { cloudOf, cloudVolume } from '../../scripts/model-preview/cloud.mjs';

const FOLDER = 'res:/fisfx/vdb/unique/damagedgate/damaged_caldarigate_';
const maps = (density: string) =>
  Object.entries({
    DensityMap: density,
    TemperatureMap: `${FOLDER}temperature.vta`,
    TemperatureGradientMap: 'res:/texture/fx/gradients/ramp_grey_01c.dds',
  }).map(([name, resourcePath]) => ({ name, resourcePath }));
const node = (density: string) => ({
  _type: 'EveChildCloud2',
  effect: {
    resources: maps(density),
    parameters: [
      { name: 'Density', value: 75 },
      { name: 'AbsorptionPhase', value: -0.125 },
      { name: 'IntegrationSteps', value: 35.8 },
      { name: 'TemperatureControl', value: [0, 1, 0.5, 0.8] },
      { name: 'Albedo', value: [0.2, 0.3, 0.4, 1] },
    ],
  },
  lights: Array.from({ length: 5 }, () => ({
    position: [0, 0.1, 0],
    radius: 0.2,
    innerRadius: 0.1,
    color: [1, 2, 3, 1],
    brightness: 0.5,
  })),
});

/** 每个数写一遍，`runs` 里的再重复几次 */
function vta(size: number[], runs: number[][]) {
  const body = deflateSync(
    Uint8Array.from(runs.flatMap(([value, more]) => (more ? [value! | 1, more] : [value!]))),
  );
  const file = new Uint8Array(92 + body.length);
  const head = new DataView(file.buffer);
  head.setUint32(0, 0x56544100);
  size.forEach((n, i) => head.setUint32(40 + i * 4, n, true));
  file.set(body, 92);
  return file;
}

it('reads the cloud of a damaged gate, at most four lamps', () => {
  const cloud = cloudOf(node(`${FOLDER}density.vta`), [1])!;
  expect(cloud).toMatchObject({
    matrix: [1],
    volumes: [`${FOLDER}density_lowdetail.vta`, `${FOLDER}temperature_lowdetail.vta`],
    density: 75,
    steps: 36,
    heat: [0, 1, 0.5],
    albedo: [0.2, 0.3, 0.4],
  });
  expect(cloud.lamps).toHaveLength(4);
  // 0.5 ×（0.5 × 2 + 1）的三次方
  expect(cloud.lamps[0]).toEqual({
    position: [0, 0.1, 0],
    radius: 0.2,
    inner: 0.5,
    color: [4, 8, 12],
  });
});

it('leaves every other cloud out', () => {
  expect(cloudOf(node('res:/fisfx/vdb/abyss/a.vta'), [1])).toBeUndefined();
  expect(cloudOf({ _type: 'EveChildCloud2' }, [1])).toBeUndefined();
});

it('unpacks the runs and halves the volume', async () => {
  // 4 × 4 × 4：下面一半是空的，上面一半是 200
  const half = [
    [0, 7],
    [200, 7],
  ];
  const density = vta([4, 4, 4], [...half, ...half, ...half, ...half]);
  const { size, cells } = await cloudVolume(density, vta([4, 4, 4], [[100, 63]]));
  expect(size).toEqual([2, 2, 2]);
  expect([...cells]).toEqual([
    0, 100, 0, 100, 200, 100, 200, 100, 0, 100, 0, 100, 200, 100, 200, 100,
  ]);
});

it('is darker further down', async () => {
  const full = vta([4, 16, 4], [[200, 255]]);
  const { shadeSize, shade, thickest } = await cloudVolume(full, full);
  expect(shadeSize).toEqual([1, 4, 1]);
  expect([...shade]).toEqual([223, 159, 96, 32]);
  expect(thickest).toBeCloseTo(200 / 255);
});

it('refuses a file that does not add up', async () => {
  const good = vta([2, 2, 2], [[4, 7]]);
  await expect(cloudVolume(vta([2, 2, 2], [[4, 3]]), good)).rejects.toThrow('4 of 8');
  await expect(cloudVolume(new Uint8Array(200), good)).rejects.toThrow('not a .vta file');
});
