import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { BattleKillmail } from '../types';
import { createFrozenKillSource } from '../frozenSource';
import { collectKills, manualFromState, parseState, serializeState } from '../shareState';

let online = true;
vi.mock('@/core/backend', () => ({
  backendUrl: (path: string) => `https://backend.test${path}`,
  isBackendOnline: () => online,
  probeBackend: async () => undefined,
}));
vi.mock('@/core/capabilities/kills', () => ({
  adaptBackendKill: (kill: unknown) => kill,
  killSource: {},
}));

const { loadShare, saveShare, ShareError, ID_BATCH } = await import('../shareApi');

const kill = (
  id: number,
  minutes: number,
  system = 30000142,
  victimAlliance = 1,
): BattleKillmail => ({
  killmailID: id,
  hash: 'h',
  time: new Date(Date.UTC(2026, 11, 1, 18, minutes)).toISOString(),
  solarSystemID: system,
  victim: { allianceID: victimAlliance, characterID: id, shipTypeID: 587, damageTaken: 1 },
  attackers: [
    { allianceID: 2, characterID: 900 + id, shipTypeID: 588, damageDone: 1, finalBlow: true },
  ],
});

describe('createFrozenKillSource', () => {
  const kills = [kill(1, 0), kill(2, 5, 30000144), kill(3, 10, 30000142, 7), kill(4, 70)];
  const source = createFrozenKillSource(kills);
  const from = Date.UTC(2026, 11, 1, 17, 59);
  const to = Date.UTC(2026, 11, 1, 18, 30);

  it('按星系和时间过滤，新的在前，没有 zkb 要补', async () => {
    const found = await source.getWindow!({ type: 'systemID', id: 30000142 }, from, to);
    expect(found?.map((k) => k.killmailID)).toEqual([3, 1]);
    expect(source.zkbPending()).toBe(0);
  });

  it('按联盟过滤：受害者或攻击者都算', async () => {
    const asVictim = await source.getWindow!({ type: 'allianceID', id: 7 }, from, to);
    expect(asVictim?.map((k) => k.killmailID)).toEqual([3]);
    const asAttacker = await source.getWindow!({ type: 'allianceID', id: 2 }, from, to);
    expect(asAttacker?.map((k) => k.killmailID)).toEqual([3, 2, 1]);
    expect(await source.getWindow!({ type: 'allianceID', id: 99 }, from, to)).toEqual([]);
  });

  it('单封击杀按 ID 取，没有就空', async () => {
    expect((await source.getKillmails({ entity: { type: 'killID', id: 2 } }))[0]?.killmailID).toBe(
      2,
    );
    expect(await source.getKillmails({ entity: { type: 'killID', id: 99 } })).toEqual([]);
  });
});

describe('快照状态', () => {
  it('序列化和读回互为逆运算，含手动改过的阵营', () => {
    const manual = new Map([
      [
        'battle:5',
        new Map([
          ['a:1', 'side-2'],
          ['c:9', 'excluded'],
        ]),
      ],
    ]);
    const state = serializeState({
      query: { kill: '123', kills: '4,5', share: 'old', bm: '1.2', bs: '3', view: 'ship' },
      level: 'battle',
      selectedId: 5,
      edits: { merges: [[1, 2]], splits: [3], adds: [] },
      manual,
      ourSideId: 'side-1',
    });
    expect(state.query).toEqual({ kill: '123', kills: '4,5', view: 'ship' });
    const back = parseState(JSON.parse(JSON.stringify(state)));
    expect(back).toEqual(state);
    expect(manualFromState(back!)).toEqual(manual);
  });

  it('坏数据：版本不对、编辑格式不对都被丢掉', () => {
    expect(parseState(null)).toBeUndefined();
    expect(parseState({ v: 2 })).toBeUndefined();
    const parsed = parseState({
      v: 1,
      query: { kill: '1', x: 5 },
      level: 'nope',
      edits: { merges: [[1], [2, 3], 'x'], splits: ['a'], adds: [] },
      manual: [['k', [['a:1', 's']]], 'bad'],
    });
    expect(parsed?.level).toBe('battle');
    expect(parsed?.query).toEqual({ kill: '1' });
    expect(parsed?.edits).toEqual({ merges: [[2, 3]], splits: [], adds: [] });
    expect(parsed?.manual).toHaveLength(1);
  });

  it('collectKills 按 ID 去重', () => {
    expect(
      collectKills([kill(1, 0), kill(2, 1)], undefined, [kill(2, 1), kill(3, 2)]).map(
        (k) => k.killmailID,
      ),
    ).toEqual([1, 2, 3]);
  });
});

type Call = { url: string; body: unknown };
const fakeFetch = (replies: (call: Call) => { status: number; body: unknown }) => {
  const calls: Call[] = [];
  const fetchImpl = async (url: string, init?: { body?: string }) => {
    const call = { url, body: init?.body ? JSON.parse(init.body) : undefined };
    calls.push(call);
    const reply = replies(call);
    return { ok: reply.status < 400, status: reply.status, json: async () => reply.body };
  };
  return { calls, fetchImpl };
};

describe('saveShare', () => {
  beforeEach(() => {
    online = true;
  });
  const state = serializeState({
    query: { kill: '1' },
    level: 'battle',
    selectedId: undefined,
    edits: { merges: [], splits: [], adds: [] },
    manual: new Map(),
    ourSideId: 'side-1',
  });

  it('先按 1000 一批问缺哪些，缺的击杀随保存一起带上', async () => {
    const kills = Array.from({ length: ID_BATCH + 5 }, (_, i) => kill(i + 1, 0));
    const { calls, fetchImpl } = fakeFetch((call) =>
      call.url.endsWith('/v1/kills/missing')
        ? {
            status: 200,
            body: {
              missing: (call.body as { ids: number[] }).ids.filter((id) => id === 3 || id === 1003),
            },
          }
        : { status: 201, body: { code: 'Abc123XyZ0' } },
    );
    const code = await saveShare({ state, kills }, fetchImpl);
    expect(code).toBe('Abc123XyZ0');
    const missingCalls = calls.filter((call) => call.url.endsWith('/missing'));
    expect(missingCalls).toHaveLength(2);
    expect((missingCalls[0]!.body as { ids: number[] }).ids).toHaveLength(ID_BATCH);
    const save = calls.find((call) => call.url.endsWith('/shares'))!.body as {
      killIds: number[];
      kills: BattleKillmail[];
      state: unknown;
    };
    expect(save.killIds).toHaveLength(ID_BATCH + 5);
    expect(save.kills.map((k) => k.killmailID)).toEqual([3, 1003]);
    expect(save.state).toEqual(state);
  });

  it('带分享图时以 base64 放进 image，太大的图不带', async () => {
    const png = new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3])], {
      type: 'image/png',
    });
    const sent = fakeFetch((call) =>
      call.url.endsWith('/missing')
        ? { status: 200, body: { missing: [] } }
        : { status: 201, body: { code: 'Abc123XyZ0' } },
    );
    await saveShare({ state, kills: [kill(1, 0)], image: png }, sent.fetchImpl);
    const body = sent.calls.find((call) => call.url.endsWith('/shares'))!.body as {
      image?: string;
    };
    expect(body.image).toBe('iVBORwECAw==');
    const big = new Blob([new Uint8Array(2 * 1024 * 1024 + 1)]);
    const skipped = fakeFetch((call) =>
      call.url.endsWith('/missing')
        ? { status: 200, body: { missing: [] } }
        : { status: 201, body: { code: 'Abc123XyZ0' } },
    );
    await saveShare({ state, kills: [kill(1, 0)], image: big }, skipped.fetchImpl);
    expect(
      (skipped.calls.find((call) => call.url.endsWith('/shares'))!.body as { image?: string })
        .image,
    ).toBeUndefined();
  });

  it('后端错误码原样带出；离线时不发请求', async () => {
    const limited = fakeFetch((call) =>
      call.url.endsWith('/missing')
        ? { status: 200, body: { missing: [] } }
        : { status: 429, body: { error: 'rate_limited' } },
    );
    await expect(
      saveShare({ state, kills: [kill(1, 0)] }, limited.fetchImpl),
    ).rejects.toMatchObject({ code: 'rate_limited' });
    online = false;
    const none = fakeFetch(() => ({ status: 200, body: {} }));
    await expect(saveShare({ state, kills: [kill(1, 0)] }, none.fetchImpl)).rejects.toBeInstanceOf(
      ShareError,
    );
    expect(none.calls).toHaveLength(0);
  });
});

describe('loadShare', () => {
  beforeEach(() => {
    online = true;
  });

  it('读快照后按 1000 一批取击杀', async () => {
    const ids = Array.from({ length: ID_BATCH + 2 }, (_, i) => i + 1);
    const state = serializeState({
      query: { kill: '1' },
      level: 'battle',
      selectedId: 4,
      edits: { merges: [[1, 2]], splits: [], adds: [] },
      manual: new Map(),
      ourSideId: 'side-1',
    });
    const { calls, fetchImpl } = fakeFetch((call) =>
      call.url.includes('/shares/')
        ? {
            status: 200,
            body: {
              code: 'Abc',
              createdAt: 1_700_000_000,
              killCount: ids.length,
              state,
              killIds: ids,
            },
          }
        : {
            status: 200,
            body: { kills: (call.body as { ids: number[] }).ids.map((id) => kill(id, 0)) },
          },
    );
    const loaded = await loadShare('Abc', fetchImpl);
    expect(loaded?.kills).toHaveLength(ids.length);
    expect(loaded?.state.selectedId).toBe(4);
    expect(calls.filter((call) => call.url.endsWith('/ids'))).toHaveLength(2);
  });

  it('没有这个码返回 undefined', async () => {
    const { fetchImpl } = fakeFetch(() => ({ status: 404, body: { error: 'share not found' } }));
    expect(await loadShare('nope', fetchImpl)).toBeUndefined();
  });
});
