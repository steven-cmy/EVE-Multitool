import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HelperTailer, helperUrl, parsePairing } from '../helperSource';
import type { WsLike } from '../relayClient';

class FakeWs implements WsLike {
  sent: string[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  send(d: string) { this.sent.push(d); }
  close() {}
  recv(o: unknown) { this.onmessage?.({ data: JSON.stringify(o) }); }
}
let sockets: FakeWs[] = [];
const factory = () => { const w = new FakeWs(); sockets.push(w); return w; };
beforeEach(() => { sockets = []; vi.useFakeTimers(); });
afterEach(() => vi.useRealTimers());

const HEAD = ['------', '  Gamelog', '  Listener: Alpha', '  Session Started: 2026.01.01 12:00:00', '------'];
const hit = (sec: number, n: number) => `[ 2026.01.01 12:00:${String(sec).padStart(2, '0')} ] (combat) <color=0xff00ffff><b>${n}</b> <color=0x77ffffff><font size=10>to</font> <b><color=0xffffffff>Rat</b><font size=10><color=0x77ffffff> - Hits`;

describe('pairing', () => {
  it('reads the port and token from the address fragment', () => {
    const token = 'a'.repeat(32);
    expect(parsePairing(`#helper=47821.${token}`)).toEqual({ port: 47821, token });
    expect(parsePairing('#helper=99999.' + token)).toBeUndefined();
    expect(parsePairing('#helper=47821.short')).toBeUndefined();
    expect(parsePairing('')).toBeUndefined();
    expect(helperUrl({ port: 1234, token })).toBe(`ws://127.0.0.1:1234/ws?token=${token}`);
  });
});

describe('HelperTailer', () => {
  const open = () => {
    const t = new HelperTailer('ws://x', factory);
    sockets[0].onopen?.();
    return t;
  };

  it('asks to resume from the last sequence and parses forwarded lines', async () => {
    const t = open();
    expect(JSON.parse(sockets[0].sent[0])).toEqual({ type: 'resume', after: 0 });
    sockets[0].recv({ type: 'hello', v: 1, version: '0.1.0', session: 's1' });
    sockets[0].recv({ type: 'header', file: '20260101_120000_42.txt', lines: HEAD });
    sockets[0].recv({ type: 'lines', file: '20260101_120000_42.txt', from: 1, lines: [hit(1, 100), hit(2, 200), hit(3, 50)] });
    const batches = await t.poll();
    expect(batches).toHaveLength(1);
    expect(batches[0]).toMatchObject({ char: 'id:42', name: 'Alpha' });
    expect(batches[0].events.length).toBe(3);
  });

  it('does not repeat lines it already has after a reconnect', async () => {
    const t = open();
    sockets[0].recv({ type: 'hello', v: 1, session: 's1' });
    sockets[0].recv({ type: 'lines', file: '20260101_120000_42.txt', from: 1, lines: [hit(1, 100), hit(2, 200)] });
    expect((await t.poll())[0].events.length).toBe(2);
    sockets[0].onclose?.();
    vi.advanceTimersByTime(1000);
    sockets[1].onopen?.();
    expect(JSON.parse(sockets[1].sent[0])).toEqual({ type: 'resume', after: 2 });
    sockets[1].recv({ type: 'hello', v: 1, session: 's1' });
    // 重叠的补发：序号 2 已经有了
    sockets[1].recv({ type: 'lines', file: '20260101_120000_42.txt', from: 2, lines: [hit(2, 200), hit(3, 300)] });
    const b = await t.poll();
    expect(b[0].events.length).toBe(1);
    expect(b[0].events[0].amount).toBe(300);
  });

  it('after a helper restart it starts over but drops events it already saw', async () => {
    const t = open();
    sockets[0].recv({ type: 'hello', v: 1, session: 's1' });
    sockets[0].recv({ type: 'lines', file: '20260101_120000_42.txt', from: 1, lines: [hit(1, 100), hit(2, 200)] });
    await t.poll();
    sockets[0].onclose?.();
    vi.advanceTimersByTime(1000);
    sockets[1].onopen?.();
    sockets[1].recv({ type: 'hello', v: 1, session: 's2' });
    sockets[1].recv({ type: 'header', file: '20260101_120000_42.txt', lines: HEAD });
    sockets[1].recv({ type: 'lines', file: '20260101_120000_42.txt', from: 1, lines: [hit(1, 100), hit(2, 200), hit(3, 300)] });
    const b = await t.poll();
    expect(b[0].events.map((e) => e.amount)).toEqual([300]);
  });

  it('counts gaps reported by the helper', () => {
    const t = open();
    sockets[0].recv({ type: 'gap', oldest: 50 });
    expect(t.gaps).toBe(1);
  });
});
