import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { newBin, type SecondBin } from '../bins';
import { RelayUplink, RelayViewer, applySnapshot, emptyRoom, roomSocketUrl, type WsLike } from '../relayClient';

class FakeWs implements WsLike {
  sent: string[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  closed = false;
  send(d: string) { this.sent.push(d); }
  close() { this.closed = true; }
  open() { this.onopen?.(); }
  recv(o: unknown) { this.onmessage?.({ data: JSON.stringify(o) }); }
  drop() { this.onclose?.(); }
  json() { return this.sent.map((s) => JSON.parse(s) as Record<string, unknown>); }
}

const mkBin = (char: string, t: number, seq: number, dmg = 100): SecondBin => ({ ...newBin(char, t, seq), dmgOut: { Rat: dmg } });

let sockets: FakeWs[] = [];
const factory = () => { const w = new FakeWs(); sockets.push(w); return w; };
beforeEach(() => { sockets = []; vi.useFakeTimers(); });
afterEach(() => vi.useRealTimers());

describe('url', () => {
  it('turns the backend address into a websocket address for the room', () => {
    expect(roomSocketUrl('https://api.example.org/', 'abcd2345')).toBe('wss://api.example.org/v1/relay/rooms/ABCD2345/ws');
    expect(roomSocketUrl('http://localhost:8080', 'ABCD2345')).toBe('ws://localhost:8080/v1/relay/rooms/ABCD2345/ws');
  });
});

describe('uplink', () => {
  it('sends hello then bins, keeps them until acked, and resends after reconnect', () => {
    const up = new RelayUplink('ws://x', { factory });
    up.setChars(new Map([['id:1', 'Alpha']]));
    up.push([mkBin('id:1', 1000, 0), mkBin('id:1', 1001, 1)]);
    sockets[0].open();
    up.tick();
    const [hello, bins] = sockets[0].json();
    expect(hello).toMatchObject({ type: 'hello', v: 1, chars: [{ char: 'id:1', name: 'Alpha' }] });
    expect((bins as { bins: unknown[] }).bins).toHaveLength(2);
    expect(up.backlog).toBe(2);
    sockets[0].recv({ type: 'ack', char: 'id:1', upTo: 0 });
    expect(up.backlog).toBe(1);
    // 断线：1 秒后重连，未确认的桶重新发出
    sockets[0].drop();
    expect(up.statusText).toBe('reconnecting');
    vi.advanceTimersByTime(1000);
    sockets[1].open();
    const again = sockets[1].json();
    expect(again[0]).toMatchObject({ type: 'hello' });
    expect((again[1] as { bins: { seq: number }[] }).bins.map((b) => b.seq)).toEqual([1]);
    sockets[1].recv({ type: 'ack', char: 'id:1', upTo: 1 });
    expect(up.backlog).toBe(0);
    expect(up.acked).toBe(2);
  });

  it('does not send the same bins twice while waiting for the ack', () => {
    const up = new RelayUplink('ws://x', { factory });
    up.push([mkBin('id:1', 1000, 0)]);
    sockets[0].open();
    up.tick();
    up.tick();
    expect(sockets[0].sent.filter((s) => s.includes('"bins"')).length).toBe(1);
  });

  it('drops buffered bins older than the limit and reports a gap', () => {
    const up = new RelayUplink('ws://x', { factory });
    up.push([mkBin('id:1', 1000, 0), mkBin('id:1', 1000 + 700, 1)]);
    expect(up.backlog).toBe(1);
    sockets[0].open();
    up.tick();
    expect(sockets[0].json().some((m) => m.type === 'gap')).toBe(true);
  });

  it('hides target names when asked, and stops on fatal errors', () => {
    let hide = true;
    const up = new RelayUplink('ws://x', { factory, hideTargets: () => hide });
    up.push([mkBin('id:1', 1000, 0)]);
    sockets[0].open();
    up.tick();
    const msg = sockets[0].json().find((m) => m.type === 'bins') as { bins: SecondBin[] };
    expect(msg.bins[0].dmgOut).toEqual({ '?': 100 });
    hide = false;
    sockets[0].recv({ type: 'error', code: 'banned' });
    expect(up.statusText).toBe('closed');
    expect(up.error).toBe('banned');
  });

  it('backs off progressively between reconnect attempts', () => {
    const up = new RelayUplink('ws://x', { factory });
    for (const wait of [1000, 2000, 4000]) {
      sockets[sockets.length - 1].drop();
      vi.advanceTimersByTime(wait - 1);
      const before = sockets.length;
      vi.advanceTimersByTime(1);
      expect(sockets.length).toBe(before + 1);
    }
    up.stop();
  });
});

describe('viewer', () => {
  it('subscribes on open and merges full and delta snapshots', () => {
    const updates: number[] = [];
    const v = new RelayViewer('ws://x', { factory, every: 2, onUpdate: (s) => updates.push(s.members.size) });
    sockets[0].open();
    expect(sockets[0].json()[0]).toEqual({ type: 'sub', every: 2, detail: 'members' });
    const row = (c: string, d: number) => ({ char: c, name: c, dps: [d, d, d], hps30: 0, taken10: 0, dmgOut: d, repOut: 0, idle: 0 });
    sockets[0].recv({ type: 'snap', t: 1, full: true, count: 2, teamDps: [30, 30, 30], teamHps30: 0, focus: 0.5, members: [row('a', 10), row('b', 20)], removed: [], targets: [{ key: 'X', damage: 5 }], ctl: [] });
    sockets[0].recv({ type: 'snap', t: 2, full: false, count: 1, teamDps: [40, 40, 40], teamHps30: 0, focus: 0.6, members: [row('a', 40)], removed: ['b'] });
    expect(updates).toEqual([2, 1]);
    expect(v.state.members.get('a')?.dps[0]).toBe(40);
    expect(v.state.targets).toEqual([{ key: 'X', damage: 5 }]);
    expect(v.state.focus).toBe(0.6);
    v.stop();
  });

  it('applySnapshot keeps targets when the delta omits them', () => {
    const s = applySnapshot(emptyRoom(), { type: 'snap', full: true, t: 1, targets: [{ key: 'A', damage: 1 }], members: [] });
    expect(applySnapshot(s, { type: 'snap', full: false, t: 2, members: [] }).targets).toEqual([{ key: 'A', damage: 1 }]);
  });
});

describe('applySnapshot: 电容与毁空', () => {
  it('并入 teamCap、dry、energy，缺省时保留上一条', async () => {
    const { applySnapshot, emptyRoom } = await import('../relayClient');
    const a = applySnapshot(emptyRoom(), { t: 5, full: true, teamCap: [1, 2, 3, 4, 5, 6], dry: [{ char: 'a', type: 'neut', other: 'Rat', per: 0, full: 360, cycles: 3, start: 1, end: 5 }], energy: [{ key: 'Rat', neut: 10, nos: 0 }], members: [] });
    expect(a.teamCap).toEqual([1, 2, 3, 4, 5, 6]);
    expect(a.dry[0].other).toBe('Rat');
    const b = applySnapshot(a, { t: 6, members: [] });
    expect(b.dry).toBe(a.dry);
    expect(b.energy).toBe(a.energy);
    expect(b.teamCap).toBe(a.teamCap);
  });
});
