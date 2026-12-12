import { describe, expect, it } from 'vitest';
import { LiveSession } from '../live';
import { LogTailer, type TailFile } from '../tail';

const W = '<color=0x77ffffff><font size=10>';
const line = (sec: number, n: number) => `[ 2026.01.01 12:00:${String(sec).padStart(2, '0')} ] (combat) <color=0xff00ffff><b>${n}</b> ${W}to</font> <b><color=0xffffffff>Rat</b><font size=10>${W} - Hits\r\n`;
const header = '------\r\n  Gamelog\r\n  Listener: Alpha\r\n  Session Started: 2026.01.01 12:00:00\r\n------\r\n';
const T0 = Date.UTC(2026, 0, 1, 12, 0, 0);

class FakeFile implements TailFile {
  data = new Uint8Array();
  lastModified = T0;
  constructor(public name: string) {}
  get size() { return this.data.length; }
  append(text: string) { const b = new TextEncoder().encode(text); const n = new Uint8Array(this.data.length + b.length); n.set(this.data); n.set(b, this.data.length); this.data = n; }
  async read(a: number, b: number) { return this.data.slice(a, b); }
}

describe('live tailing', () => {
  it('reads only appended bytes, handles half lines and emits per-second rates', async () => {
    const f = new FakeFile('20260101_120000_42.txt');
    f.append(header + line(1, 100) + line(2, 200));
    const seen: number[] = [];
    const s = new LiveSession(new LogTailer(async () => [f]), { onBins: (b) => seen.push(...b.map((x) => x.t - T0 / 1000)) });
    await s.step(T0 + 3000);
    const c = s.chars.get('id:42')!;
    expect(c.name).toBe('Alpha');
    expect(c.metrics.totals.dmgOut).toBe(300);
    expect(c.metrics.dps(10)).toBe(30);
    // 半行：先写一半，不应产生事件；补全后产生
    const full = line(4, 50);
    f.append(full.slice(0, 40));
    await s.step(T0 + 5000);
    expect(c.metrics.totals.dmgOut).toBe(300);
    f.append(full.slice(40));
    await s.step(T0 + 6000);
    expect(c.metrics.totals.dmgOut).toBe(350);
    expect(seen).toEqual([1, 2, 4]);
  });

  it('old data slides out of the window as the clock advances with no new lines', async () => {
    const f = new FakeFile('20260101_120000_42.txt');
    f.append(header + line(1, 600));
    const s = new LiveSession(new LogTailer(async () => [f]));
    await s.step(T0 + 2000);
    expect(s.chars.get('id:42')!.metrics.dps(10)).toBe(60);
    await s.step(T0 + 20000);
    expect(s.chars.get('id:42')!.metrics.dps(10)).toBe(0);
    expect(s.chars.get('id:42')!.metrics.totals.dmgOut).toBe(600);
  });

  it('restarts from the top when a file is truncated and ignores stale files', async () => {
    const f = new FakeFile('20260101_120000_42.txt');
    const stale = new FakeFile('20250101_120000_7.txt');
    stale.lastModified = T0 - 3 * 3600 * 1000;
    stale.append(header + line(1, 999));
    f.append(header + line(1, 100));
    const s = new LiveSession(new LogTailer(async () => [f, stale]));
    await s.step(T0 + 2000);
    expect(s.chars.has('id:7')).toBe(false);
    f.data = new TextEncoder().encode(header + line(5, 30));
    await s.step(T0 + 6000);
    expect(s.chars.get('id:42')!.metrics.totals.dmgOut).toBe(130);
  });

  it('backfill only reads the tail of a huge existing file', async () => {
    const f = new FakeFile('20260101_120000_42.txt');
    f.append(header + line(1, 100).repeat(50));
    const s = new LiveSession(new LogTailer(async () => [f], { backfillBytes: 400 }));
    await s.step(T0 + 2000);
    const got = s.chars.get('id:42')!.metrics.totals.dmgOut;
    expect(got).toBeGreaterThan(0);
    expect(got).toBeLessThan(5000);
  });
});
