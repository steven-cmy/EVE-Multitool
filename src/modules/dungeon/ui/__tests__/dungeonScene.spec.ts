// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { roomsFile } from '../../domain/__tests__/fixture';
import { buildRooms, thingsIn } from '../../domain/data';
import { ABILITY_LOOK } from '../abilityLook';
import { DungeonScene, type SceneOptions } from '../dungeonScene';
import { KIND_LOOK } from '../kindLook';
import type { SceneModels } from '../sceneModels';

vi.mock('../kindLook', async (original) => ({
  ...(await original<object>()),
  kindIcons: async () => new Map(),
}));

vi.mock('../abilityLook', async (original) => ({
  ...(await original<object>()),
  abilityImage: () => Promise.reject(new Error('offline')),
}));

let frames: FrameRequestCallback[] = [];
let now = 0;
let still = false;
let written: { text: string; x: number; y: number }[] = [];
let resize = () => {};
const rooms = buildRooms(roomsFile(), 101)!;

beforeEach(() => {
  frames = [];
  now = 0;
  still = false;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => frames.push(run));
  vi.stubGlobal('cancelAnimationFrame', () => (frames = []));
  vi.stubGlobal('matchMedia', () => ({ matches: still }));
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(run: () => void) {
        resize = run;
      }
      observe() {}
      disconnect() {}
    },
  );
  Object.defineProperty(document, 'fonts', { configurable: true, value: { load: async () => [] } });
  HTMLCanvasElement.prototype.setPointerCapture = () => undefined;
  const context = new Proxy({} as Record<string, unknown>, {
    get: (target, key: string) =>
      target[key] ??
      (key === 'measureText'
        ? (text: string) => ({ width: text.length * 6 })
        : key === 'fillText'
          ? (text: string, x: number, y: number) => written.push({ text, x, y })
          : key.endsWith('Gradient')
            ? () => ({ addColorStop() {} })
            : () => undefined),
  });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as never);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** 播完动画，返回最后一帧写的字 */
const settle = () => {
  for (let i = 0; i < 100 && frames.length; i++) {
    now += 50;
    const waiting = frames;
    frames = [];
    written = [];
    for (const run of waiting) run(now);
  }
  return written.map(({ text }) => text);
};
const texts = {
  room: (index: number) => `room ${index + 1}`,
  about: () => 'about',
  gate: ({ to }: { to?: number }) => `to ${to}`,
  thing: ({ id }: { id: number }) => `thing ${id}`,
  landing: 'landing',
  landingNear: 'near',
  away: (meters: number) => `${meters / 1000} km`,
};
const setup = (index?: number, size: [number, number] = [900, 600]) => {
  const box = document.createElement('div');
  const grow = ([width, height]: [number, number]) =>
    Object.defineProperties(box, {
      clientWidth: { configurable: true, value: width },
      clientHeight: { configurable: true, value: height },
    });
  grow(size);
  const events = { onPick: vi.fn(), onRoom: vi.fn(), onEdge: vi.fn(), onTurn: vi.fn() };
  const scene = new DungeonScene(box, events, texts);
  scene.setRooms(rooms, index);
  settle();
  return { box, canvas: box.querySelector('canvas')!, events, scene, grow };
};
const options = (part: Partial<SceneOptions> = {}): SceneOptions => ({
  hidden: new Set(),
  rings: true,
  mode: '3d',
  ...part,
});
const at = (canvas: HTMLElement, type: string, x: number, y: number) =>
  canvas.dispatchEvent(new MouseEvent(type, { clientX: x, clientY: y, button: 0, bubbles: true }));
const click = (canvas: HTMLElement, { x, y }: { x: number; y: number }) => {
  at(canvas, 'pointerdown', x, y);
  at(canvas, 'pointerup', x, y);
};

it('总览写出每一间，点圈里进去，点空白不算', () => {
  const { canvas, events } = setup();
  expect(settle).not.toThrow();
  const names = written.filter(({ text }) => text.startsWith('room'));
  expect(names.map(({ text }) => text).sort()).toEqual(['room 1', 'room 2', 'room 3']);
  const spot = names.find(({ text }) => text === 'room 1')!;
  // 名称写在圈的正下方
  click(canvas, { x: spot.x, y: spot.y - 40 });
  expect(events.onRoom).toHaveBeenCalledWith(0);
  click(canvas, { x: 1, y: 1 });
  expect(events.onRoom).toHaveBeenCalledTimes(1);
  expect(events.onPick).toHaveBeenCalledWith(undefined);
});

it('单间：写落点、门去哪里和距离圈，都在画面里；点图标选中，落点拉线写距离', () => {
  const { scene, canvas, events } = setup(1);
  scene.setOptions(options());
  expect(settle()).toEqual(expect.arrayContaining(['landing', 'to 2', '20 km']));
  for (const { x, y } of written.filter(({ text }) => !text.endsWith('km'))) {
    expect(x > 0 && x < 900 && y > 0 && y < 600).toBe(true);
  }
  const gate = written.find(({ text }) => text === 'to 2')!;
  const { id } = rooms[1]!.gates[0]!;
  // 字在图标右边 13 像素，或左边
  for (const x of [gate.x - 13, gate.x + 'to 2'.length * 6 + 13]) click(canvas, { x, y: gate.y });
  expect(events.onPick).toHaveBeenCalledWith(id);
  scene.setPicked([id]);
  expect(settle()).toContain('28 km');
});

it('关掉的种类和距离圈不画', () => {
  const { scene } = setup(1);
  scene.setOptions(options({ hidden: new Set(['gate']), rings: false }));
  expect(settle()).toEqual(['landing']);
});

it('刷怪点画成圈，不写字；点圈里选中，写名称和距离；关掉就不画', () => {
  const { scene, canvas, events } = setup(1);
  const context = document.createElement('canvas').getContext('2d')! as unknown as {
    strokeStyle: string;
    arc: unknown;
  };
  let circles: { x: number; y: number; r: number }[] = [];
  context.arc = (x: number, y: number, r: number) =>
    context.strokeStyle === KIND_LOOK.spawn.color && circles.push({ x, y, r });
  const draw = (part: Partial<SceneOptions> = {}) => {
    circles = [];
    scene.setOptions(options({ rings: false, ...part }));
    return settle();
  };
  expect(draw().sort()).toEqual(['landing', 'to 2']);
  expect(circles).toHaveLength(2);
  const { spawns } = rooms[1]!;
  for (const { x, y, r } of circles) click(canvas, { x: x + r - 1, y });
  expect(events.onPick.mock.calls.flat().sort()).toEqual(spawns.map(({ id }) => id).sort());
  scene.setPicked([spawns[1]!.id]);
  expect(draw()).toEqual(expect.arrayContaining([`thing ${spawns[1]!.id}`, '30 km']));
  scene.setPicked([]);
  expect(draw({ hidden: new Set(['spawn']) }).sort()).toEqual(['landing', 'to 2']);
  expect(circles).toEqual([]);
});

it('刷怪点写第几波；分散距离是实线圈、警戒距离是虚线圈，平时暗，选中同一点的东西时变亮', () => {
  const { scene } = setup(1);
  const room = rooms[1]!;
  const spawn = { ...room.spawns[0]!, aggression: 250000, jitter: 1500 };
  scene.setRooms([{ ...room, index: 0, spawns: [spawn] }], 0);
  const context = document.createElement('canvas').getContext('2d')! as unknown as {
    strokeStyle: string;
    stroke: unknown;
    setLineDash: unknown;
  };
  let dash: number[] = [];
  let lines: string[] = [];
  context.setLineDash = (next: number[]) => (dash = next);
  context.stroke = () => lines.push(`${context.strokeStyle} ${dash.length ? 'dashed' : 'solid'}`);
  const draw = () => {
    lines = [];
    return settle();
  };
  scene.setOptions(options({ rings: false }));
  scene.setRats({ marks: new Map(), bands: [], waves: new Map([[spawn.id, 'initial']]) });
  expect(draw()).toContain('initial');
  const { color } = KIND_LOOK.spawn;
  const dim = lines.filter((line) => line.startsWith('rgba(255, 90, 79'));
  expect(dim.map((line) => line.split(' ').pop()).sort()).toEqual(['dashed', 'solid']);
  expect(lines).not.toContain(`${color} dashed`);
  scene.setPicked([spawn.id]);
  expect(draw()).toContain(`thing ${spawn.id} · initial`);
  expect(lines).toContain(`${color} dashed`);
});

it('画成模型的：点中模型范围内就选中，名称写在圈外，关掉的种类不交给模型画；可以靠得更近', () => {
  const { scene, canvas, events } = setup(1);
  const room = rooms[1]!;
  const sentry = room.items.find(({ kind }) => kind === 'sentry')!;
  scene.setOptions(options({ rings: false }));
  scene.setPicked([sentry.id]);
  settle();
  const label = () => written.find(({ text }) => text === `thing ${sentry.id}`)!;
  const before = label();
  const given: number[][] = [];
  const nears: number[] = [];
  const models = {
    renew: vi.fn(),
    paint: (_: unknown, camera: { distance: number }, __: unknown, things: { id: number }[]) => {
      given.push(things.map(({ id }) => id));
      nears.push(camera.distance);
      return new Map([[sentry.id, 100]]);
    },
  };
  scene.setModels(models as unknown as SceneModels);
  settle();
  expect(given.slice(-1)[0]).toContain(sentry.id);
  expect(Math.abs(label().x - before.x)).toBeGreaterThan(80);
  // 图标的范围只有十几像素
  const center = before.x - 13;
  click(canvas, { x: center, y: before.y + 50 });
  expect(events.onPick).toHaveBeenLastCalledWith(sentry.id);

  scene.setOptions(options({ rings: false, hidden: new Set(['sentry']) }));
  settle();
  expect(given.slice(-1)[0]).not.toContain(sentry.id);
  for (let i = 0; i < 80; i++) {
    canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: -500, cancelable: true }));
    canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: 500, cancelable: true }));
    settle();
  }
  const least = Math.min(...nears);
  scene.setModels(undefined);
  settle();
  expect(least).toBeGreaterThanOrEqual(60);
  scene.show(2);
  settle();
});

it('落点就是信标时不写星标的名字，写在圈下面；信标关掉后照旧', () => {
  const { scene } = setup(1);
  const room = rooms[1]!;
  const { at } = room.landing!;
  const beacon = { ...room.items[0]!, id: 99, kind: 'beacon' as const, at };
  scene.setRooms(
    [{ ...room, index: 0, landing: { at, sure: true, beacon: true }, items: [beacon] }],
    0,
  );
  scene.setOptions(options({ rings: false }));
  expect(settle()).toContain('near');
  scene.setOptions(options({ rings: false, hidden: new Set(['beacon']) }));
  expect(settle()).toContain('landing');
});

it('刷怪点和炮台在同一处时，点中心选中炮台', () => {
  const { scene, canvas, events } = setup(1);
  const room = rooms[1]!;
  const sentry = room.items.find(({ kind }) => kind === 'sentry')!;
  scene.setRooms([{ ...room, index: 0, spawns: [{ ...room.spawns[0]!, at: sentry.at }] }], 0);
  scene.setOptions(options({ rings: false }));
  scene.setPicked([sentry.id]);
  settle();
  const { x, y } = written.find(({ text }) => text === `thing ${sentry.id}`)!;
  // 字在图标右边 13 像素
  click(canvas, { x: x - 13, y });
  expect(events.onPick).toHaveBeenCalledWith(sentry.id);
});

it('进一间、回总览都有过渡；减少动态效果时直接到', () => {
  const { scene } = setup();
  scene.show(1);
  now += 10;
  expect(frames).toHaveLength(1);
  expect(settle()).toContain('landing');
  scene.show(undefined);
  expect(settle()).toContain('room 3');
  still = true;
  const quick = setup();
  quick.scene.show(1);
  written = [];
  for (const run of frames.splice(0)) run(now);
  expect(written.map(({ text }) => text)).toContain('landing');
  expect(frames).toHaveLength(0);
});

it('单间缩小到头后停一下再缩小，报给页面回总览；总览里不报', () => {
  const wheel = (canvas: HTMLElement) => {
    canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: -100, cancelable: true }));
    settle();
    now += 300;
  };
  const inside = setup(1);
  for (let i = 0; i < 8; i++) wheel(inside.canvas);
  expect(inside.events.onEdge).toHaveBeenCalledWith(1);
  const all = setup();
  for (let i = 0; i < 8; i++) wheel(all.canvas);
  expect(all.events.onEdge).not.toHaveBeenCalled();
});

it('俯视时东南西北和真实坐标一样，拖动是平移；换大小后还放得下', () => {
  const { scene, canvas, grow } = setup(1);
  scene.setOptions(options({ mode: '2d', rings: false }));
  settle();
  const find = (text: string) => written.find((item) => item.text === text)!;
  // 炮台等都比落点靠西（+X），画在左边；门在北（+Z），画在上面
  expect(find('to 2').y).toBeLessThan(find('landing').y - 50);
  const before = find('landing');
  at(canvas, 'pointerdown', 400, 300);
  at(canvas, 'pointermove', 440, 320);
  at(canvas, 'pointerup', 440, 320);
  settle();
  expect(find('landing').x - before.x).toBeCloseTo(40);
  expect(find('landing').y - before.y).toBeCloseTo(20);
  scene.reset();
  settle();
  grow([390, 500]);
  resize();
  settle();
  for (const { x, y } of written) expect(x > 0 && x < 390 && y > 0 && y < 500).toBe(true);
});

it('没有房间时画布是空的；拆掉后不再画', () => {
  const { scene, box } = setup();
  scene.setRooms([], undefined);
  expect(settle()).toEqual([]);
  scene.dispose();
  expect(box.querySelector('canvas')).toBeNull();
  scene.setPicked([1]);
  expect(frames).toHaveLength(0);
  expect(thingsIn(rooms[0]!)).toHaveLength(1);
});

it('扰频画红圈、扰断画橙圈；正在看的那群怪的距离画成圈，字写在圈边上', () => {
  const { scene } = setup(1);
  settle();
  const context = document.createElement('canvas').getContext('2d')! as unknown as {
    strokeStyle: string;
    arc: unknown;
  };
  const rings: string[] = [];
  context.arc = () => rings.push(context.strokeStyle);
  scene.setRats({
    marks: new Map([[rooms[1]!.items[0]!.id, ['scram', 'disrupt', 'web']]]),
    bands: [{ room: 1, range: [80000, 90000], text: 'far group' }],
    waves: new Map(),
  });
  expect(settle()).toContain('far group');
  expect(rings).toContain(ABILITY_LOOK.scram.color);
  expect(rings).toContain(ABILITY_LOOK.disrupt.color);
  scene.setRats({ marks: new Map(), bands: [], waves: new Map() });
  expect(settle()).not.toContain('far group');
});

it('换 2D、3D 只转角度，焦点和远近不变；罗盘转回北朝上、转到俯视，并报出转了多少', () => {
  const { scene, canvas, events } = setup(1);
  const camera = () => scene['camera'];
  at(canvas, 'pointerdown', 400, 300);
  at(canvas, 'pointermove', 460, 300);
  at(canvas, 'pointerup', 460, 300);
  canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: -200, cancelable: true }));
  settle();
  const { target, distance, yaw } = camera();
  expect(yaw).not.toBe(0);
  expect(events.onTurn.mock.lastCall![0]).not.toBe(0);
  scene.faceNorth();
  settle();
  expect(camera()).toMatchObject({ yaw: 0, target, distance });
  expect(events.onTurn.mock.lastCall![0]).toBeCloseTo(0);
  scene.lookDown();
  settle();
  expect(camera()).toMatchObject({ pitch: Math.PI / 2, flat: 0, target, distance });
  scene.setOptions(options({ mode: '2d' }));
  settle();
  expect(camera()).toMatchObject({ yaw: 0, flat: 1, target, distance });
  scene.setOptions(options());
  settle();
  expect(camera()).toMatchObject({ yaw: 0, flat: 0, target, distance });
  expect(camera().pitch).toBeLessThan(1);
});

it('总览为了不挡住转过的角度不带进房间；自己转过的照旧', () => {
  const { scene, canvas } = setup();
  scene['camera'] = { ...scene['camera'], ...scene['level'] };
  scene.show(1);
  settle();
  expect(scene['camera'].yaw).toBe(0);
  at(canvas, 'pointerdown', 400, 300);
  at(canvas, 'pointermove', 460, 300);
  at(canvas, 'pointerup', 460, 300);
  const { yaw } = scene['camera'];
  scene.show(2);
  expect(scene['camera'].yaw).toBe(yaw);
});

it('正在进一间时换 2D：照样进去', () => {
  const { scene } = setup();
  scene.show(1);
  now += 50;
  scene.setOptions(options({ mode: '2d' }));
  expect(settle()).toContain('landing');
  expect(scene['camera'].flat).toBe(1);
});

it('从一间到另一间：新的马上可用，画面从那个方向滑进来；途中再换接着滑；减少动态效果时直接到', () => {
  const { scene } = setup(1);
  settle();
  scene.show(2);
  expect(scene['index']).toBe(2);
  const first = scene['sliding']!;
  const resting = scene['camera'];
  // 总览里第 3 间在第 2 间的哪一边，就从哪一边进来
  const [x] = first.slide.from;
  expect(Math.hypot(...first.slide.from)).toBeGreaterThan(500);
  expect(first.slide.out[0]).toBeCloseTo(-x);
  now += 100;
  for (const run of frames.splice(0)) run(now);
  // 只是画的时候挪开
  expect(scene['camera']).toBe(resting);
  scene.show(1);
  expect(scene['sliding']).not.toBe(first);
  expect(settle()).toContain('landing');
  expect(scene['sliding']).toBeUndefined();
  still = true;
  const quick = setup(1);
  quick.scene.show(2);
  expect(quick.scene['sliding']).toBeUndefined();
});

it('布景关着时模型照画，但点不中；同一处的刷怪点照样选中', () => {
  const { scene, canvas, events } = setup(1);
  const [room] = buildRooms(roomsFile(), 204)!;
  const prop = room!.items.find(({ kind }) => kind === 'scenery')!;
  const [spawn] = room!.spawns;
  let given: number[] = [];
  const models = {
    renew: () => undefined,
    paint: (_: unknown, __: unknown, ___: unknown, things: { id: number }[]) => {
      given = things.map(({ id }) => id);
      return new Map([[prop.id, 200]]);
    },
  };
  scene.setModels(models as unknown as SceneModels);
  scene.setRooms([room!], 0);
  scene.setPicked([spawn!.id]);
  scene.setOptions(options({ rings: false, hidden: new Set(['scenery', 'structure']) }));
  settle();
  expect(given).toEqual([spawn!.id, prop.id]);
  const { x, y } = written.find(({ text }) => text === `thing ${spawn!.id}`)!;
  click(canvas, { x: x - 13, y });
  expect(events.onPick).toHaveBeenLastCalledWith(spawn!.id);
  // 模型范围内、刷怪点以外
  click(canvas, { x: x - 13, y: y + 60 });
  expect(events.onPick).toHaveBeenLastCalledWith(undefined);
  scene.setOptions(options({ rings: false }));
  settle();
  // 换个地方点，免得算成双击
  click(canvas, { x: x - 13, y: y - 60 });
  expect(events.onPick).toHaveBeenLastCalledWith(prop.id);
});
