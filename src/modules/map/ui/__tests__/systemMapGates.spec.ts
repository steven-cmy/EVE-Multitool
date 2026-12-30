// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import type { MapSystem } from '@/shared/route/types';
import type { RouteLine } from '../../domain/gateLines';
import type { SystemBody } from '../../domain/systemBodies';
import { gateView } from '../gateView';
import { lineLook, PLAIN_LINE } from '../lineLook';
import { SystemMap } from '../systemMap';

vi.mock('@/modules/items', () => ({
  loadSimpleModels: async () => undefined,
  loadPreloader: async () => undefined,
}));

const [HERE, EAST, WEST] = [1, 2, 3];
const place = (id: number, x: number) =>
  ({
    id,
    name: `S${id}`,
    security: 0.5,
    position: [x, 0, 0],
    flat: [x, 0],
  }) as unknown as MapSystem;
const systems = new Map([place(HERE, 0), place(EAST, 1), place(WEST, -1)].map((s) => [s.id, s]));
const body = (id: number, kind: string, x: number, to?: number) =>
  ({
    id,
    kind,
    name: `${kind} ${id}`,
    typeID: 0,
    typeName: '',
    position: [x, 0, 0],
    destination: to && { systemID: to, gateID: 0, name: `S${to}`, security: 0.5 },
  }) as unknown as SystemBody;
// 系内 +X 在画面左边
const bodies = [body(10, 'star', 0), body(12, 'gate', -1e12, EAST), body(13, 'gate', 1e12, WEST)];

const NO_ROUTE: RouteLine = { nodes: [], kinds: [], colors: [] };
const view = (route = NO_ROUTE, more: Partial<Parameters<typeof gateView>[0]> = {}) =>
  gateView({
    here: systems.get(HERE),
    bodies,
    systems,
    mode: '2d',
    route,
    bridges: [],
    camps: [],
    colorOf: ({ id }) => (id === HERE ? '#ff0000' : '#00ff00'),
    dashOf: () => undefined,
    securityOf: () => ({ text: '0.5', color: '#ffff00' }),
    nameOf: (kind, name) => (kind === 'gate' ? name : `${kind} · ${name}`),
    ...more,
  });
const THROUGH: RouteLine = {
  nodes: [WEST, HERE, EAST],
  kinds: ['gate', 'gate'],
  colors: ['#0000ff', '#00ffff'],
};

it('路线从哪座星门出去：导航时看现在走的那一次', () => {
  expect(view().onward).toBeUndefined();
  expect(view(THROUGH).onward).toBe(12);
  expect(view({ ...THROUGH, nodes: [WEST, 8, EAST] }).onward).toBeUndefined();
  expect(view({ ...THROUGH, kinds: ['gate', 'jump'] }).onward).toBeUndefined();
  // 经过两次
  const twice: RouteLine = {
    nodes: [HERE, EAST, HERE, WEST],
    kinds: ['gate', 'gate', 'gate'],
    colors: ['#0000ff', '#0000ff', '#0000ff'],
  };
  expect(view(twice).onward).toBe(12);
  expect(view({ ...twice, next: 1 }).onward).toBe(13);
});

let frames: FrameRequestCallback[] = [];
let strokes: { width: number; style: unknown; canvas: HTMLCanvasElement }[] = [];
let texts: string[] = [];
let still = false;
let map: SystemMap;
const events = {
  onPick: vi.fn(),
  onMenu: vi.fn(),
  onLink: vi.fn(),
  onEnter: vi.fn(),
  onLinkMenu: vi.fn(),
};
/** 播一帧 */
const frame = () => {
  const now = frames;
  frames = [];
  for (const run of now) run(performance.now());
};
const settle = () => {
  for (let i = 0; i < 5 && frames.length; i++) frame();
};
const fire = (
  type: string,
  x: number,
  y: number,
  { pointerType = 'mouse', ...more }: MouseEventInit & { pointerType?: string } = {},
) => {
  const event = new MouseEvent(type, { clientX: x, clientY: y, bubbles: true, ...more });
  Object.assign(event, { pointerId: 1, pointerType });
  map['canvas'].dispatchEvent(event);
};
const click = (x: number, y: number, more: object = {}) => {
  fire('pointerdown', x, y, more);
  fire('pointerup', x, y, more);
};

beforeEach(() => {
  [frames, strokes, texts, still] = [[], [], [], false];
  for (const spy of Object.values(events)) spy.mockClear();
  vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => frames.push(run));
  vi.stubGlobal('cancelAnimationFrame', () => (frames = []));
  vi.stubGlobal('matchMedia', () => ({ matches: still }));
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  Object.defineProperty(document, 'fonts', { configurable: true, value: { load: async () => [] } });
  HTMLCanvasElement.prototype.setPointerCapture = () => undefined;
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
    this: HTMLCanvasElement,
  ) {
    const state: Record<string, unknown> = { globalAlpha: 1 };
    return new Proxy(state, {
      get: (target, key: string) => {
        if (key in target) return target[key];
        if (key === 'measureText') return (text: string) => ({ width: text.length * 6 });
        if (key === 'createLinearGradient' || key === 'createRadialGradient') {
          return () => {
            const stops: unknown[] = [];
            return { stops, addColorStop: (_: number, color: string) => stops.push(color) };
          };
        }
        if (key === 'fillText') return (text: string) => texts.push(text);
        if (key !== 'stroke') return () => undefined;
        return () =>
          strokes.push({
            width: target.lineWidth as number,
            style: target.strokeStyle,
            canvas: this,
          });
      },
    });
  } as never);
  const box = document.createElement('div');
  Object.defineProperties(box, { clientWidth: { value: 800 }, clientHeight: { value: 600 } });
  document.body.append(box);
});
afterEach(() => {
  map?.dispose();
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
const make = (gates = view(), colored = false) => {
  map = new SystemMap(document.body.firstElementChild as HTMLElement, events, () => '#888888');
  map.setMode('2d');
  map.setBodies(bodies);
  map.reset();
  map.setGates(gates, colored);
  settle();
};
/** 亮光那一块画布 */
const glow = () => document.querySelectorAll('canvas')[1];

describe('重画', () => {
  it('没有路线时画完就停', () => {
    make();
    expect(frames).toHaveLength(0);
    expect(glow()).toBeUndefined();
  });

  it('有路线时只动亮光，不重画整张图；暂停后停下', () => {
    make(view(THROUGH));
    const draw = vi.spyOn(map as unknown as { draw: () => void }, 'draw');
    for (let i = 0; i < 10; i++) frame();
    expect(frames).toHaveLength(1);
    expect(draw).not.toHaveBeenCalled();
    map.pause();
    expect(frames).toHaveLength(0);
    expect(glow()!.width).toBe(1);
    map.requestDraw();
    expect(frames).toHaveLength(0);
    map.resume();
    settle();
    expect(frames).toHaveLength(1);
  });

  it('减少动态效果时没有亮光', () => {
    still = true;
    make(view(THROUGH));
    expect(frames).toHaveLength(0);
  });

  it('路线不经过这里时没有亮光', () => {
    make(view({ ...THROUGH, nodes: [EAST, WEST], kinds: ['gate'] }));
    expect(frames).toHaveLength(0);
  });
});

describe('连线的样子', () => {
  it('平时是轨道那样的细线；打开开关后从本星系的颜色到目的地的', () => {
    make();
    const plain = strokes.filter(({ width, style }) => width === 1 && style === PLAIN_LINE);
    expect(plain.length).toBeGreaterThanOrEqual(2);
    strokes = [];
    map.setGates(view(), true);
    settle();
    const tinted = strokes.filter(({ width }) => width === 1.6);
    expect(tinted).toHaveLength(2);
    expect((tinted[0]!.style as { stops: string[] }).stops).toEqual([
      'rgba(255, 0, 0, 1)',
      'rgba(0, 255, 0, 1)',
    ]);
  });

  it('路线用到的一直是路线的颜色，宽 3 像素', () => {
    for (const colored of [false, true]) {
      make(view(THROUGH), colored);
      const own = strokes.filter(({ width, canvas }) => width === 3 && canvas !== glow());
      const wide = new Set(own.map(({ style }) => style));
      expect(wide).toEqual(new Set(['#0000ff', '#00ffff']));
      map.dispose();
      strokes = [];
    }
  });

  it('隐藏星门时只留路线用到的', () => {
    make(view({ ...THROUGH, nodes: [HERE, EAST], kinds: ['gate'] }));
    map.setHidden(new Set(['gate']), true);
    strokes = [];
    frame();
    const lines = strokes.filter(({ canvas }) => canvas !== glow());
    expect(lines.map(({ width }) => width)).toEqual([3]);
  });

  it('过渡时从星图的样子变成细线，虚线换成实线', () => {
    const colors = ['#ff0000', '#00ff00'] as const;
    expect(lineLook([...colors], true, 0)).toMatchObject({ width: 1.6, solid: 0, dashed: 1 });
    expect(lineLook([...colors], true, 1)).toMatchObject({
      width: 1,
      colors: [PLAIN_LINE, PLAIN_LINE],
      solid: 1,
      dashed: 0,
    });
  });

  it('堵门只标在对应的星门上，跳桥从恒星出发', () => {
    const camp = { color: '#ff0000', glow: 1, diamond: false };
    const { lines } = view(NO_ROUTE, {
      camps: [
        { ...camp, from: HERE, to: EAST },
        { ...camp, from: WEST, to: HERE },
      ],
      bridges: [{ a: EAST, b: HERE, color: '#4ade80' }],
    });
    const shown = lines.map(({ key, gate, camp: near, farCamp }) => [key, gate, !!near, !!farCamp]);
    expect(shown).toEqual([
      ['gate:2', 12, true, false],
      ['gate:3', 13, false, true],
      ['bridge:2', undefined, false, false],
    ]);
  });
});

describe('指着才写目的地', () => {
  // 画布中间是恒星，右边的星门通往 S2，线继续往右
  const LINE = [770, 300] as const;
  const keys = (ctrl: boolean, shift: boolean) => ({ ctrl, shift });

  it('平时不写；鼠标指着时写，移开就收', () => {
    make();
    expect(texts).not.toContain('S2');
    fire('pointermove', ...LINE);
    settle();
    expect(texts).toContain('S2');
    texts = [];
    fire('pointermove', 400, 100);
    settle();
    expect(texts).not.toContain('S2');
  });

  it('实体和线重叠时选中实体', () => {
    make();
    const gate = map['drawn'].find(({ body: { id } }) => id === 12)!;
    click(gate.x, gate.y);
    expect(events.onPick).toHaveBeenCalledWith(12);
    expect(events.onLink).not.toHaveBeenCalled();
  });

  it('单击只选中目的地，带上按着的键，紧接着再点一下才进入；右键是那个星系的菜单', () => {
    make();
    click(...LINE);
    expect(events.onLink).toHaveBeenLastCalledWith(EAST, keys(false, false));
    expect(events.onEnter).not.toHaveBeenCalled();
    click(...LINE);
    expect(events.onEnter).toHaveBeenCalledExactlyOnceWith(EAST);
    expect(events.onLink).toHaveBeenCalledTimes(1);
    fire('pointermove', 400, 100);
    click(100, 100);
    click(...LINE, { ctrlKey: true, shiftKey: true });
    expect(events.onLink).toHaveBeenLastCalledWith(EAST, keys(true, true));
    click(...LINE, { button: 2 });
    expect(events.onLinkMenu).toHaveBeenCalledWith(EAST, { x: LINE[0], y: LINE[1] });
  });

  it('触屏点线选中并写出名称，双击名称也进入，点别处收起', () => {
    make();
    const touch = { pointerType: 'touch' };
    click(...LINE, touch);
    settle();
    expect(events.onLink).toHaveBeenCalledExactlyOnceWith(EAST, keys(false, false));
    expect(texts).toContain('S2');
    const [left, top] = map['tag']!.box!;
    // 名称上下各放宽到 36 像素
    click(left + 5, top - 8, touch);
    expect(events.onEnter).not.toHaveBeenCalled();
    click(left + 5, top - 8, touch);
    expect(events.onEnter).toHaveBeenCalledExactlyOnceWith(EAST);
    click(400, 100, touch);
    settle();
    expect(map['tag']).toBeUndefined();
  });
});

it('“连线使用星图颜色”默认关，存过的能读回来', async () => {
  const load = async () => {
    vi.resetModules();
    return (await import('../lineColors')).lineColors;
  };
  localStorage.clear();
  const first = await load();
  expect(first.value).toBe(false);
  first.value = true;
  await nextTick();
  expect((await load()).value).toBe(true);
  localStorage.clear();
});

describe('名称下面的说明', () => {
  const NOTES = new Map([[12, { text: 'Agents 3', marks: [] }]]);
  const redraw = (change: () => void) => {
    texts = [];
    change();
    settle();
  };
  it('写在名称下面；清空后、名称关掉时不写', () => {
    make();
    redraw(() => map.setNotes(NOTES));
    expect(texts).toContain('gate 12');
    expect(texts).toContain('Agents 3');
    // 悬停显示原文只认名称那一行
    expect(map['written'].find(({ id }) => id === 12)).toMatchObject({ text: 'gate 12' });
    const [, top, , bottom] = map['written'].find(({ id }) => id === 12)!.box;
    expect(bottom - top).toBe(14);
    redraw(() => map.setHidden(new Set(), false));
    expect(texts).not.toContain('Agents 3');
    redraw(() => map.setHidden(new Set(), true));
    expect(texts).toContain('Agents 3');
    redraw(() => map.setNotes(new Map()));
    expect(texts).not.toContain('Agents 3');
  });
  it('放不下两行时只写名称', () => {
    make();
    const wide = { text: 'x'.repeat(200), marks: [] };
    redraw(() => map.setNotes(new Map([[12, wide]])));
    expect(texts).toContain('gate 12');
    expect(texts).not.toContain(wide.text);
  });
});
