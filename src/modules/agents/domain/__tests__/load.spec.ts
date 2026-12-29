import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AGENTS, NAMES, systemOf } from './fixture';

const systems = vi.hoisted(() => ({ known: true }));
vi.mock('@/core/sde/npcNames', () => ({
  loadNpcNames: () => Promise.resolve(),
  npcStationSystem: (id: number) => (systems.known ? systemOf(id) : undefined),
}));

/** 文件名 → 依次返回的内容，最后一个一直用下去 */
let files: Record<string, unknown[]>;
const asked: string[] = [];
beforeEach(() => {
  vi.resetModules();
  systems.known = true;
  asked.length = 0;
  files = { agents: [AGENTS], 'agent-names-en': [NAMES], 'agent-names-zh': [NAMES] };
  vi.stubGlobal('fetch', async (url: string) => {
    const name = /([\w-]+)\.json$/.exec(url)![1]!;
    asked.push(name);
    const list = files[name];
    const body = list && (list.length > 1 ? list.shift() : list[0]);
    return { ok: !!body, json: async () => body };
  });
});
afterEach(() => vi.unstubAllGlobals());

const load = async (lang: string) => (await import('../load')).loadAgentData(lang);

it('中文用自己的名字文件，德语用英文的；同一种语言只下载一次', async () => {
  await load('zh');
  await load('zh');
  expect(asked.sort()).toEqual(['agent-names-zh', 'agents']);
  expect((await load('de')).byID.get(2)!.name).toBe('Zwei');
  expect(asked).toContain('agent-names-en');
});
it('两个文件的版本不同时重取一次，还不同就报错', async () => {
  files['agent-names-en'] = [{ ...NAMES, release: 'r0' }, NAMES];
  expect((await load('en')).agents.length).toBeGreaterThan(0);
  vi.resetModules();
  files['agent-names-en'] = [{ ...NAMES, release: 'r0' }];
  await expect(load('en')).rejects.toThrow(/differ/);
});
it('失败不缓存；空间站的星系都查不到时报错', async () => {
  systems.known = false;
  await expect(load('en')).rejects.toThrow(/npc-names/);
  systems.known = true;
  await expect(load('en')).resolves.toBeTruthy();
});
