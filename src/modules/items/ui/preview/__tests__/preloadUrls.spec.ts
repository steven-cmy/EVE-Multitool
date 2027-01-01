// @vitest-environment node
/** 后台下载的地址和第一次画的时候要的逐字相同 */
import { gzipSync } from 'node:zlib';
import { expect, it, vi } from 'vitest';
import type { MapPackIndex } from '../../../../../../scripts/map-models/build.mjs';
import { firstUrls } from '../simple/files';
import type { ModelQuality } from '../simple/quality';
import { SimpleModels } from '../simple/SimpleModels';

vi.mock('three', async (original) => ({
  ...(await original<typeof import('three')>()),
  WebGLRenderer: class {
    domElement = { addEventListener() {} };
    setPixelRatio() {}
    setClearColor() {}
    getPixelRatio = () => 2;
    setScissorTest() {}
  },
}));
vi.mock('@/core/backend/models', () => ({ modelsBase: () => '/models' }));
vi.mock('@/core/sde/queries', () => ({
  getSdeRecord: async () => ({
    graphicFile: 'res:/dx9/model/worldobject/planet/moon/moon01_h.dds',
  }),
}));
vi.stubGlobal('window', { devicePixelRatio: 2 });

const area = { index: 0, count: 1, textures: { albedo: 'res:/t/a.dds', normal: 'res:/t/n.dds' } };
const pack = {
  hulls: { gate: { high: 'high.bin', mid: 'mid.bin' } },
  looks: { 7: { hull: 'gate', side: 2048, areas: [area], parts: { lights: 'l.bin' } } },
  balls: {
    9: { kind: 'height', tints: [] },
    10: { kind: 'height', map: 'res:/t/a.dds', ramp: 'res:/t/n.dds' },
  },
  stations: { looks: {} },
} as unknown as MapPackIndex;
const folder = Object.fromEntries(
  ['a.dds', 'n.dds', 'moon01_h.dds'].map((n) => [n, [`${n}_1`, 5]]),
);

it.each([
  [{ graphicID: 7 }, 'high'],
  [{ graphicID: 7 }, 'mid'],
  [{ graphicID: 9, ball: { pattern: 3 } }, 'high'],
  [{ graphicID: 10, ball: {} }, 'high'],
] as const)('%o %s', async (part, detail) => {
  const asked: string[] = [];
  vi.stubGlobal('fetch', async (url: string) => {
    if (url.includes('/folder?')) return Response.json(folder);
    asked.push(url);
    return new Response(gzipSync('x'));
  });
  const quality: ModelQuality = {
    detail,
    textures: 'large',
    lights: true,
    particles: true,
    motion: true,
    boards: true,
    extras: true,
  };
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const urls = await firstUrls(pack, quality, part);
  expect(asked).toEqual([]);
  const models = new SimpleModels(() => {}, pack, quality);
  models.preload([part]);
  expect(models.busy()).toBe(true);
  await vi.waitFor(() => expect(asked.length).toBeGreaterThanOrEqual(urls.length));
  expect(urls.length).toBeGreaterThan(0);
  expect(new Set(asked.slice(0, urls.length))).toEqual(new Set(urls));
  vi.restoreAllMocks();
});
