/** 把星系里面要画的连线凑齐：星门、路线、跳桥、堵门（纯函数），画在 systemMap.ts 里 */
import type { MapMode, MapSystem } from '@/shared/route/types';
import {
  farPoint,
  hopsIn,
  joined,
  lightPath,
  lineKey,
  type HopKind,
  type LightPath,
  type RouteLine,
} from '../domain/gateLines';
import type { Vec3 } from '@/shared/orbit/camera';
import type { SystemBody } from '../domain/systemBodies';

/** 堵门的标记 */
export interface CampLook {
  color: string;
  /** 亮度，0 到 1 */
  glow: number;
  diamond: boolean;
}

export interface GateLine {
  key: string;
  /** 通往哪个星系 */
  system: number;
  /** 从哪座星门出发；没有的从恒星出发，画虚线 */
  gate?: number;
  far: Vec3;
  /** 指着时写的名称，跳跃和跳桥前面写明 */
  name: string;
  security: string;
  securityColor: string;
  /** 星图上两头的颜色，和跨星座、跨星域的虚线 */
  colors: readonly [string, string];
  dash?: readonly [number, number];
  /** 路线和跳桥用自己的颜色 */
  own?: { color: string; route: boolean };
  /** 堵在这一头的，和堵在对面的 */
  camp?: CampLook;
  farCamp?: CampLook;
}

export interface GateView {
  lines: GateLine[];
  /** 路线进出的两座星门之间 */
  joins: { from: number; to: number; color: string }[];
  lights: LightPath[];
  /** 路线从哪座星门出去 */
  onward?: number;
}
export const NO_GATES: GateView = { lines: [], joins: [], lights: [] };

export function gateView(input: {
  here: MapSystem | undefined;
  bodies: readonly SystemBody[];
  systems: ReadonlyMap<number, MapSystem>;
  mode: MapMode;
  route: RouteLine;
  bridges: readonly { a: number; b: number; color: string }[];
  camps: readonly (CampLook & { from: number; to: number })[];
  colorOf: (system: MapSystem) => string;
  dashOf: (from: number, to: number) => readonly [number, number] | undefined;
  securityOf: (system: MapSystem) => { text: string; color: string };
  nameOf: (kind: HopKind, name: string) => string;
}): GateView {
  const { here, bodies, systems, mode } = input;
  if (!here) return NO_GATES;
  const lines = new Map<string, GateLine>();
  const gates = new Map<number, SystemBody>();
  for (const body of bodies) if (body.destination) gates.set(body.destination.systemID, body);

  const lineTo = (kind: HopKind, id: number): GateLine | undefined => {
    const key = lineKey({ kind, system: id });
    const known = lines.get(key);
    if (known) return known;
    const there = systems.get(id);
    const gate = kind === 'gate' ? gates.get(id) : undefined;
    if (!there || (kind === 'gate' && !gate)) return undefined;
    const far = farPoint(gate?.position ?? [0, 0, 0], here, there, mode);
    if (!far) return undefined;
    const security = input.securityOf(there);
    const line: GateLine = {
      key,
      system: id,
      gate: gate?.id,
      far,
      name: input.nameOf(kind, there.name),
      security: security.text,
      securityColor: security.color,
      colors: [input.colorOf(here), input.colorOf(there)],
      dash: input.dashOf(here.id, id),
    };
    lines.set(key, line);
    return line;
  };

  for (const id of gates.keys()) lineTo('gate', id);
  for (const { a, b, color } of input.bridges) {
    if (a !== here.id && b !== here.id) continue;
    const line = lineTo('bridge', a === here.id ? b : a);
    if (line) line.own = { color, route: false };
  }
  for (const { from, to, color, glow, diamond } of input.camps) {
    if (from === to) continue;
    const near = lines.get(lineKey({ kind: 'gate', system: to }));
    if (from === here.id && near) near.camp = { color, glow, diamond };
    const other = lines.get(lineKey({ kind: 'gate', system: from }));
    if (to === here.id && other) other.farCamp = { color, glow, diamond };
  }

  const passes = hopsIn(input.route, here.id);
  const joins = new Map<string, GateView['joins'][number]>();
  // 走过几次的连线只画一次，用后面那次的颜色；导航时现在要走的最优先
  for (const pass of [...passes].sort((a, b) => Number(!!a.now) - Number(!!b.now))) {
    const { in: a, out: b, now } = pass;
    for (const hop of now === 'in' ? [b, a] : [a, b]) {
      const line = hop && lineTo(hop.kind, hop.system);
      if (line) line.own = { color: hop.color, route: true };
    }
    const [from, to] = [gates.get(a?.system ?? 0)?.id, gates.get(b?.system ?? 0)?.id];
    if (joined(pass) && from && to) {
      joins.set([from, to].sort().join(), { from, to, color: b!.color });
    }
  }
  const out = (passes.find(({ now }) => now) ?? passes[0])?.out;
  return {
    onward: out?.kind === 'gate' ? gates.get(out.system)?.id : undefined,
    lines: [...lines.values()],
    joins: [...joins.values()],
    lights: passes.flatMap((pass) => lightPath(pass) ?? []),
  };
}
