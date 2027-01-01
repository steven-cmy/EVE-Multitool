import { PerspectiveCamera, type Texture, Vector3 } from 'three';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cameraAxes, focalLength, toCamera, toScreen } from '@/shared/orbit/camera';
import type { MapPackIndex } from '../../../../../../scripts/map-models/build.mjs';
import { joinFile, splitFile } from '../../../../../../scripts/map-models/container.mjs';
import { meshFile } from '../../../../../../scripts/map-models/model.mjs';
import { filesFor, type ModelQuality, textureSize } from '../simple/quality';
import { SimpleModels } from '../simple/SimpleModels';
import { placeCamera, regionOf } from '../simple/view';

const { steps, made, decode, loadTexture, loadPackFile, loadPackBytes, initTexture, compileAsync } =
  vi.hoisted(() => ({
    initTexture: vi.fn(),
    steps: [] as string[],
    compileAsync: vi.fn(async () => undefined),
    made: [] as { path: string; size: number; dispose: ReturnType<typeof vi.fn> }[],
    decode: vi.fn(),
    loadTexture: vi.fn(),
    loadPackFile: vi.fn(),
    loadPackBytes: vi.fn(),
  }));
vi.mock('three', async (original) => ({
  ...(await original<typeof import('three')>()),
  WebGLRenderer: class {
    domElement = { width: 800, height: 600, addEventListener() {}, removeEventListener() {} };
    setPixelRatio() {}
    getPixelRatio = () => 1;
    setScissorTest() {}
    setSize() {}
    setViewport() {}
    setScissor() {}
    render() {}
    setClearColor = (_: number, alpha: number) => steps.push(`color ${alpha}`);
    clear = () => steps.push('clear');
    copyFramebufferToTexture() {}
    setRenderTarget() {}
    initTexture = initTexture;
    compileAsync = compileAsync;
    dispose() {}
    forceContextLoss() {}
  },
}));
vi.mock('@/core/sde/queries', () => ({
  getSdeRecord: async (_: string, id: number) => ({
    graphicID: id,
    graphicFile: 'res:/dx9/model/worldobject/planet/moon/moon01_h.dds',
  }),
}));
vi.mock('../decoder', () => ({ decode }));
vi.mock('../modelApi', async (original) => ({
  ...(await original<typeof import('../modelApi')>()),
  loadTexture,
}));
vi.mock('../simple/pack', () => ({ loadPackFile, loadPackBytes }));
vi.mock('../textures', () => ({
  missingExtension: () => undefined,
  makeTexture: ({ path, size }: { path: string; size: number }) => {
    const texture = { path, size, dispose: vi.fn() };
    made.push(texture);
    return texture as unknown as Texture;
  },
}));

vi.stubGlobal('window', { devicePixelRatio: 1 });

const MEDIUM: ModelQuality = {
  detail: 'high',
  textures: 'medium',
  lights: true,
  particles: true,
  motion: true,
  boards: false,
  extras: false,
};
const material = { diffuse: [1, 1, 1], fresnel: [0, 0, 0] };
const pack = {
  client: '1',
  generator: 'g',
  hulls: { gate: { high: 'high.bin', mid: 'mid.bin', source: '' } },
  looks: {
    7: {
      hull: 'gate',
      side: 2048,
      parts: {},
      areas: [
        {
          index: 0,
          count: 1,
          materials: [material, material, material, material],
          glow: [0, 0, 0],
          textures: { albedo: 'a.dds', normal: 'n.dds' },
        },
      ],
    },
  },
  balls: { 9: { kind: 'height', tints: [], source: '' } },
  stations: { source: '', looks: { 60: 7 } },
} as unknown as MapPackIndex;
const mesh = meshFile({
  position: Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0),
  normal: Float32Array.of(0, 0, 1, 0, 0, 1, 0, 0, 1),
  tangent: Float32Array.of(1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1),
  uv: new Float32Array(6),
  indices: Uint32Array.of(0, 1, 2),
  areas: [{ start: 0, count: 1 }],
});

const context = { drawImage: vi.fn() } as unknown as CanvasRenderingContext2D;
const view = { width: 800, height: 600, focal: 951 };
const pose = { right: [1, 0, 0], up: [0, 1, 0], toward: [0, 0, 1] } as const;
const draw = (models: SimpleModels, radius: number, part: object = { graphicID: 7 }) => {
  models.begin();
  return models.draw(context, view, pose, {
    parts: [part as { graphicID: number }],
    alive: true,
    x: 400,
    y: 300,
    radius,
    extent: 1000,
    light: [0, 1, 0],
    sun: 1,
  });
};
const settle = async () => {
  // 贴图、着色器分几帧备好
  for (let i = 0; i < 12; i++) await new Promise((resolve) => setTimeout(resolve));
};
const sizes = () => made.map(({ path, size }) => `${path}@${size}`);

beforeEach(() => {
  made.length = 0;
  vi.clearAllMocks();
  loadTexture.mockImplementation(async (path: string, _: AbortSignal, size: number) => ({
    path,
    size,
  }));
  loadPackFile.mockImplementation(async () => splitFile(mesh));
  loadPackBytes.mockImplementation(async () => new Uint8Array(4));
});

describe('下载哪些', () => {
  it('先用 256，靠近了整套换掉，旧的释放；拉远不往回换', async () => {
    const models = new SimpleModels(() => {}, pack, MEDIUM);
    expect(draw(models, 600)).toBe(false);
    await settle();
    expect(sizes()).toEqual(['a.dds@256', 'n.dds@256']);
    expect(draw(models, 600)).toBe(true);
    const first = [...made];
    await settle();
    expect(sizes().slice(2)).toEqual(['a.dds@1024', 'n.dds@1024']);
    expect(first.every(({ dispose }) => dispose.mock.calls.length === 1)).toBe(true);
    expect(draw(models, 30)).toBe(true);
    await settle();
    expect(made).toHaveLength(4);
    expect(loadPackFile).toHaveBeenCalledTimes(1);
    expect(decode).not.toHaveBeenCalled();
    models.dispose();
    await settle();
    expect(made.every(({ dispose }) => dispose.mock.calls.length === 1)).toBe(true);
  });

  it('有打包好的天体时不启动解码器', async () => {
    const models = new SimpleModels(() => {}, pack, MEDIUM);
    draw(models, 100, { graphicID: 9, ball: { pattern: 3 } });
    await settle();
    expect(draw(models, 100, { graphicID: 9, ball: { pattern: 3 } })).toBe(true);
    expect(made.map(({ size }) => size)).toEqual([256]);
    await settle();
    // 先有小的，大过 40 像素再换
    expect(made.map(({ size }) => size)).toEqual([256, 1024]);
    expect(decode).not.toHaveBeenCalled();
  });

  it('天体小的时候只要小贴图', async () => {
    const models = new SimpleModels(() => {}, pack, MEDIUM);
    for (let i = 0; i < 2; i++) {
      draw(models, 40, { graphicID: 9, ball: { pattern: 3 } });
      await settle();
    }
    expect(made.map(({ size }) => size)).toEqual([256]);
  });

  it.each([
    ['没有打包好的数据', undefined, false],
    ['打包好的读不了', pack, true],
  ])('%s：走原来的低精度模型', async (_, index, broken) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    if (broken) loadPackFile.mockRejectedValue(new Error('HTTP 404'));
    const geometry = { vertices: 3, indices: 3, areas: [{ start: 0, count: 1 }] };
    decode.mockResolvedValue({
      recipe: { areas: [{ index: 0, count: 1, materials: [], textures: {} }], geometry },
      geometry: new ArrayBuffer(3 * 13 * 4 + 12),
    });
    const models = new SimpleModels(() => {}, index, MEDIUM);
    draw(models, 600);
    await settle();
    expect(decode).toHaveBeenCalledWith('simple', expect.anything(), true);
    expect(draw(models, 600)).toBe(true);
    await settle();
    expect(decode).toHaveBeenCalledTimes(1);
  });

  it('手机、平板和内存小的电脑不解码最大的那几个', async () => {
    decode.mockResolvedValue(undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const asked = async () => {
      decode.mockClear();
      draw(new SimpleModels(() => {}, undefined, MEDIUM), 100);
      await settle();
      return decode.mock.calls[0]![2];
    };
    const touch = (matches: boolean) => Object.assign(window, { matchMedia: () => ({ matches }) });
    touch(true);
    expect(await asked()).toBe(false);
    touch(false);
    expect(await asked()).toBe(true);
    Object.defineProperty(navigator, 'deviceMemory', { configurable: true, value: 4 });
    expect(await asked()).toBe(false);
    Reflect.deleteProperty(navigator, 'deviceMemory');
    Reflect.deleteProperty(window, 'matchMedia');
  });

  it('空间站先用自己的外观', () => {
    expect(new SimpleModels(() => {}, pack, MEDIUM).lookOfStation(60)).toBe(7);
    expect(new SimpleModels(() => {}, pack, MEDIUM).lookOfStation(61)).toBeUndefined();
    expect(new SimpleModels(() => {}, undefined, MEDIUM).lookOfStation(60)).toBeUndefined();
  });
});

describe('一次画很多个', () => {
  const wide = { width: 800, height: 600, focal: 951, lens: 1, distance: 5000 };
  const spot = (id: number, graphicID = 7, radius = 30) => ({
    id,
    graphicID,
    at: [id * 100, 0, 0] as const,
    rotation: [0, 0, 0, 1] as const,
    radius,
    extent: 50,
  });
  const show = (models: SimpleModels, items: ReturnType<typeof spot>[]) => {
    models.begin();
    return [...models.crowd(context, wide, pose, items)];
  };

  it('同一种只下载一份；没备好的不算画了，由地图画图标', async () => {
    const models = new SimpleModels(() => {}, pack, MEDIUM);
    const items = [spot(1), spot(2), spot(3)];
    expect(show(models, items)).toEqual([]);
    expect(context.drawImage).not.toHaveBeenCalled();
    await settle();
    expect(loadPackFile).toHaveBeenCalledTimes(1);
    expect(show(models, items)).toEqual([1, 2, 3]);
    expect(context.drawImage).toHaveBeenCalledTimes(1);
    models.dispose();
  });

  it('第一帧清成透明的，不盖住地图', async () => {
    steps.length = 0;
    const models = new SimpleModels(() => {}, pack, MEDIUM);
    show(models, [spot(1)]);
    await settle();
    show(models, [spot(1)]);
    expect(steps).toEqual(['color 0', 'clear']);
    models.dispose();
  });

  it('换房间后放掉用不到的，还在用的留着', async () => {
    const models = new SimpleModels(() => {}, pack, MEDIUM);
    show(models, [spot(1)]);
    await settle();
    show(models, [spot(1)]);
    models.trim();
    await settle();
    expect(made.some(({ dispose }) => dispose.mock.calls.length)).toBe(false);
    show(models, []);
    models.trim();
    await settle();
    expect(made.every(({ dispose }) => dispose.mock.calls.length === 1)).toBe(true);
  });
});

describe('备好了才换上', () => {
  it('着色器没编译好时还画图标，数得出几个里好了几个', async () => {
    let ready = () => {};
    const change = vi.fn();
    const models = new SimpleModels(change, pack, { ...MEDIUM, lights: false });
    expect(models.progress).toBeUndefined();
    compileAsync.mockImplementation(
      () => new Promise<undefined>((done) => (ready = () => done(undefined))),
    );
    draw(models, 100);
    draw(models, 100, { graphicID: 9, ball: { pattern: 5 } });
    expect(models.progress).toEqual({ done: 0, total: 2 });
    await settle();
    expect(initTexture).toHaveBeenCalled();
    expect(models.busy()).toBe(true);
    expect(models.ready([{ graphicID: 7 }])).toBe(false);
    expect(change).not.toHaveBeenCalled();
    ready();
    await settle();
    expect(models.progress).toEqual({ done: 1, total: 2 });
    compileAsync.mockImplementation(async () => undefined);
    models.dispose();
  });

  it('同时备好的几个，一帧只换上一个', async () => {
    const models = new SimpleModels(() => {}, pack, MEDIUM);
    const parts = [{ graphicID: 7 }, { graphicID: 9, ball: { pattern: 5 } }];
    for (const part of parts) draw(models, 100, part);
    const counts: number[] = [];
    for (let i = 0; i < 40 && models.busy(); i++) {
      counts.push(parts.filter((part) => models.ready([part])).length);
      await new Promise((resolve) => setTimeout(resolve));
    }
    expect(counts).toContain(1);
    expect(models.progress).toBeUndefined();
    models.dispose();
  });

  it('没下载成的不一直算在加载里', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    loadPackFile.mockRejectedValue(new Error('offline'));
    decode.mockRejectedValue(new Error('offline'));
    const models = new SimpleModels(() => {}, pack, MEDIUM);
    draw(models, 100);
    await settle();
    expect(models.progress).toBeUndefined();
    expect(models.busy()).toBe(false);
  });
});

describe('换画质', () => {
  it('新的没到之前画旧的；连点两次，先发后到的不生效', async () => {
    const models = new SimpleModels(() => {}, pack, MEDIUM);
    draw(models, 600);
    await settle();
    draw(models, 600);
    await settle();
    const gate = () => {
      let open = () => {};
      const opened = new Promise<void>((resolve) => (open = resolve));
      return { opened, open };
    };
    const [slow, fast] = [gate(), gate()];
    loadPackFile.mockImplementation((name: string) =>
      (name === 'mid.bin' ? slow : fast).opened.then(() => splitFile(mesh)),
    );
    models.setQuality({ ...MEDIUM, detail: 'mid', textures: 'small' });
    expect(draw(models, 600)).toBe(true);
    models.setQuality({ ...MEDIUM, textures: 'large' });
    expect(draw(models, 1200)).toBe(true);
    await settle();
    expect(sizes().slice(-1)).toEqual(['n.dds@2048']);
    const now = made.slice(-2);
    slow.open();
    fast.open();
    await settle();
    expect(draw(models, 1200)).toBe(true);
    expect(now.every(({ dispose }) => dispose.mock.calls.length === 0)).toBe(true);
    expect(made.filter(({ dispose }) => dispose.mock.calls.length === 0)).toHaveLength(2);
  });

  it('灯光和动画靠近才下；关掉就释放，关着动画不下动画文件', async () => {
    const lights = joinFile({
      lights: [
        {
          position: [0, 0, 0],
          color: [1, 1, 1],
          blinkRate: 1,
          blinkPhase: 0,
          minScale: 1,
          maxScale: 2,
        },
      ],
      flares: [],
      meshes: [],
      shapes: [],
    });
    const motion = joinFile({ clips: {} }, [new Float32Array(1)]);
    const files: Record<string, Uint8Array> = { 'lights.bin': lights, 'motion.bin': motion };
    loadPackFile.mockImplementation(async (name: string) => splitFile(files[name] ?? mesh));
    const asked = () => loadPackFile.mock.calls.map(([name]) => name as string);
    const full = structuredClone(pack);
    full.looks[7]!.parts = { lights: 'lights.bin' };
    full.hulls.gate!.motion = 'motion.bin';

    const off = { ...MEDIUM, motion: false };
    const models = new SimpleModels(() => {}, full, off);
    draw(models, 49);
    await settle();
    expect(asked()).toEqual(['high.bin']);
    draw(models, 50);
    await settle();
    expect(asked()).toEqual(['high.bin', 'lights.bin']);
    draw(models, 50);
    expect(models.moving).toBe(false);
    models.setQuality(MEDIUM);
    draw(models, 50);
    expect(models.moving).toBe(true);
    expect(asked()).toEqual(['high.bin', 'lights.bin', 'motion.bin']);
    models.setQuality({ ...off, lights: false });
    draw(models, 50);
    expect(models.moving).toBe(false);
    models.setQuality(off);
    draw(models, 50);
    expect(asked().slice(-1)).toEqual(['lights.bin']);
  });

  it('不在画面里的马上释放', async () => {
    const models = new SimpleModels(() => {}, pack, MEDIUM);
    draw(models, 30);
    await settle();
    models.begin();
    models.setQuality({ ...MEDIUM, textures: 'small' });
    await settle();
    expect(made.every(({ dispose }) => dispose.mock.calls.length === 1)).toBe(true);
  });
});

it.each([
  [149, 256, 256, 256],
  [150, 256, 512, 512],
  [499, 256, 512, 512],
  [500, 256, 1024, 1024],
  [999, 256, 1024, 1024],
  [1000, 256, 1024, 2048],
])('半径 %i 像素：小 %i，中 %i，大 %i', (pixels, small, medium, large) => {
  expect(textureSize(pixels, 'small')).toBe(small);
  expect(textureSize(pixels, 'medium')).toBe(medium);
  expect(textureSize(pixels, 'large')).toBe(large);
  expect(textureSize(pixels, 'large', 1024)).toBe(Math.min(large, 1024));
});

it('列出的文件：贴图带大小，没有的部分不写', () => {
  const { looks, hulls } = pack;
  expect(filesFor(MEDIUM, looks[7]!, hulls.gate!, 600, false)).toEqual([
    'high.bin',
    'a.dds@1024',
    'n.dds@1024',
  ]);
});

describe('镜头', () => {
  it.each([
    [400, 300, 200],
    [120, 510, 60],
    [790, 20, 900],
  ])('模型中心画在 (%i, %i)，半径 %i，和地图的投影一样', (x, y, radius) => {
    const map = { target: [4, 5, 6], yaw: 0.7, pitch: 0.4, distance: 1 } as const;
    const { right, up, forward } = cameraAxes(map);
    const seen = { right, up, toward: forward.map((v) => -v) as unknown as typeof forward };
    const size = { width: 800, height: 600 };
    const focal = focalLength(size);
    const item = { x, y, radius, extent: 1000 };
    const region = regionOf(size, item, focal, false)!;
    const camera = new PerspectiveCamera();
    placeCamera(camera, size, region, seen, item, focal);
    const shown = (point: Vector3) => {
      const at = point.project(camera);
      return [
        region.left + ((at.x + 1) / 2) * region.width,
        region.top + ((1 - at.y) / 2) * region.height,
      ];
    };
    const [sx, sy] = shown(new Vector3());
    expect(sx).toBeCloseTo(x, 2);
    expect(sy).toBeCloseTo(y, 2);
    // 边上一点也和地图自己的投影重合
    const spot = [300, -200, 500] as const;
    const depth = (1000 / radius) * focal;
    const p = toCamera({ ...map, target: [0, 0, 0], distance: depth })(spot);
    const unit = 1000 / radius;
    const moved = [p[0] + (x - 400) * unit, p[1] - (y - 300) * unit, p[2]] as const;
    const wanted = toScreen(moved, size);
    const got = shown(new Vector3(...spot));
    expect(got[0]).toBeCloseTo(wanted[0], 2);
    expect(got[1]).toBeCloseTo(wanted[1], 2);
  });

  it('离得很近时画整个画面，画面外的不画', () => {
    const size = { width: 800, height: 600 };
    const item = { x: 400, y: 300, extent: 1000 };
    expect(regionOf(size, { ...item, radius: 900 }, 951, false)).toEqual({
      left: 0,
      top: 0,
      ...size,
    });
    expect(regionOf(size, { ...item, x: -400, radius: 100 }, 951, false)).toBeUndefined();
  });
});

it('牌子：够大才下载，只要用得上的图；从上往下看和关掉时没有', async () => {
  const look = pack.looks[7]!;
  const signed = {
    ...pack,
    looks: { 7: { ...look, parts: { boards: 'b.bin' } } },
    signs: { caldari: { file: 's.bin', kind: 'raw', width: 1, height: 1 } },
  } as unknown as MapPackIndex;
  const head = {
    boards: [{ usage: 5, position: [0, 0, 0], rotation: [0, 0, 0, 1], scaling: [1, 1, 1] }],
    posters: [],
  };
  loadPackFile.mockImplementation(async (file: string) =>
    file === 'b.bin' ? { head, parts: [] } : splitFile(mesh),
  );
  const models = new SimpleModels(() => {}, signed, { ...MEDIUM, boards: true });
  const show = async (radius: number, flat = false) => {
    for (let i = 0; i < 4; i++) {
      models.begin();
      models.draw(context, view, pose, {
        parts: [{ graphicID: 7 }],
        alive: true,
        id: 1,
        flat,
        signs: { 5: 'caldari' },
        x: 400,
        y: 300,
        radius,
        extent: 1000,
        light: [0, 1, 0],
        sun: 1,
      });
      await settle();
    }
    return loadPackFile.mock.calls.filter(([file]) => file === 'b.bin').length;
  };
  expect(await show(49)).toBe(0);
  expect(await show(300, true)).toBe(0);
  expect(await show(50)).toBe(1);
  expect(loadPackBytes).toHaveBeenCalledTimes(1);
  expect(loadPackBytes.mock.calls[0]![0]).toBe('s.bin');
  models.dispose();
});
