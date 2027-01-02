import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  FILES,
  GENERATE_RETRIES,
  RETRY_WAIT_MS,
  checkOnce,
  currentDir,
  cycle,
  dailyMinute,
  fetchLatestRelease,
  generateAndSwitch,
  generatorVersion,
  healthy,
  packModels,
  readStatus,
  runForever,
  runGenerator,
  secondsUntil,
} from './lib.mjs';
import { startFixture } from './fixture-server.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const script = path.join(here, '..', '..', '..', 'scripts', 'build-sde-index.mjs');
/** 假服务器上没有客户端文件：生成脚本应当照常生成其余的 */
const withoutClient = (fx) => {
  process.env.EVE_BINARIES_BASE = fx.base;
  process.env.EVE_RESOURCES_BASE = fx.base;
};
const DAY = Math.floor(1_800_000_000 / 86_400) * 86_400;

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'sde-index-test-'));
const target = (volume) => path.basename(fs.readlinkSync(path.join(volume, 'current')));
const releases = (volume) => fs.readdirSync(path.join(volume, 'releases')).sort();

/** 假生成器：写全部文件，release 字段写成 `written`；`mutate` 可以搞破坏。 */
const fakeRun = (written, mutate) => async ({ outDir, release }) => {
  for (const name of FILES) {
    fs.writeFileSync(path.join(outDir, name), JSON.stringify({ release: written ?? release }));
  }
  mutate?.(outDir);
};

/** 假时钟：sleep 只拨时间，不真的等。 */
const makeCtx = (volume, over = {}) => {
  const clock = { now: DAY + 10 * 3600, sleeps: [] };
  const ctx = {
    volume,
    generator: 'g1',
    now: () => clock.now,
    sleep: async (ms) => {
      clock.sleeps.push(ms);
      clock.now += Math.round(ms / 1000);
    },
    log: () => {},
    latest: async () => '2026-12-01',
    run: fakeRun(),
    ...over,
  };
  return { ctx, clock };
};

test('成功时切换 current，写好 status.json，全部文件都在', async () => {
  const volume = tmp();
  const { ctx } = makeCtx(volume);
  assert.equal(await checkOnce(ctx), 'generated');
  for (const name of FILES) assert.ok(fs.existsSync(path.join(currentDir(volume), name)), name);
  const status = readStatus(volume);
  assert.equal(status.release, '2026-12-01');
  assert.equal(status.lastError, null);
  assert.ok(status.generatedAt && status.lastCheckedAt);
  assert.ok(!fs.existsSync(path.join(volume, 'current.tmp')));
  // current 是相对符号链接
  assert.ok(!path.isAbsolute(fs.readlinkSync(path.join(volume, 'current'))));
});

test('release 没变但 current 缺文件（升级后多了新文件）：重新生成', async () => {
  const volume = tmp();
  let runs = 0;
  const { ctx, clock } = makeCtx(volume, { run: async (args) => { runs += 1; return fakeRun()(args); } });
  await checkOnce(ctx);
  fs.rmSync(path.join(currentDir(volume), 'rigs.json'));
  clock.now += 3600;
  assert.equal(await checkOnce(ctx), 'generated');
  assert.equal(runs, 2);
  assert.ok(fs.existsSync(path.join(currentDir(volume), 'rigs.json')));
});

for (const name of ['map-ore.json', 'dungeons.json', 'wormhole-views-space.json']) {
  test(`没有客户端数据（${name} 的 client 是 0）：release 没变也再试，取到后不再试`, async () => {
    const volume = tmp();
    let client = 0;
    const { ctx } = makeCtx(volume, {
      run: fakeRun(undefined, (dir) =>
        fs.writeFileSync(path.join(dir, name), JSON.stringify({ client })),
      ),
    });
    await checkOnce(ctx);
    client = 123;
    assert.equal(await checkOnce(ctx), 'generated');
    assert.equal(await checkOnce(ctx), 'unchanged');
  });
}

test('文件清单和生成脚本写的一样', async () => {
  const { ROOM_FILES } = await import('../../../scripts/dungeons.mjs');
  assert.deepEqual(FILES.filter((name) => name.startsWith('dungeon-rooms-')), ROOM_FILES);
});

test('release 没变但生成脚本变了（或旧状态没记脚本版本）：重新生成一次', async () => {
  const volume = tmp();
  let runs = 0;
  const { ctx, clock } = makeCtx(volume, {
    generator: undefined,
    run: async (args) => { runs += 1; return fakeRun()(args); },
  });
  await checkOnce(ctx);
  assert.equal(readStatus(volume).generator, undefined);
  for (const generator of ['g1', 'g2']) {
    clock.now += 3600;
    assert.equal(await checkOnce({ ...ctx, generator }), 'generated');
    assert.equal(readStatus(volume).generator, generator);
    clock.now += 3600;
    assert.equal(await checkOnce({ ...ctx, generator }), 'unchanged');
  }
  assert.equal(runs, 3);
});

test('生成脚本变了但生成失败：继续用旧索引，下次再试', async () => {
  const volume = tmp();
  const { ctx, clock } = makeCtx(volume);
  await checkOnce(ctx);
  const before = target(volume);
  clock.now += 3600;
  const upgraded = { ...ctx, generator: 'g2' };
  await assert.rejects(checkOnce({ ...upgraded, run: async () => { throw new Error('boom'); } }), /boom/);
  assert.equal(target(volume), before);
  assert.equal(readStatus(volume).generator, 'g1');
});

test('脚本版本：引用的模块变了也算变，换行符不影响', () => {
  const dir = tmp();
  const main = path.join(dir, 'main.mjs');
  const write = (value, eol = '\n') => {
    fs.writeFileSync(main, ["import fs from 'node:fs';", "import { a } from './part.mjs';", ''].join(eol));
    fs.writeFileSync(path.join(dir, 'part.mjs'), `export const a = ${value};${eol}`);
    return generatorVersion(main);
  };
  const first = write(1);
  assert.equal(write(1, '\r\n'), first);
  assert.notEqual(write(2), first);
  assert.match(generatorVersion(script), /^[0-9a-f]{16}$/);
});

test('release 没变：不生成，只更新检查时间', async () => {
  const volume = tmp();
  let runs = 0;
  const { ctx, clock } = makeCtx(volume, { run: async (args) => { runs += 1; return fakeRun()(args); } });
  await checkOnce(ctx);
  const first = readStatus(volume).lastCheckedAt;
  clock.now += 3600;
  assert.equal(await checkOnce(ctx), 'unchanged');
  assert.equal(runs, 1);
  assert.notEqual(readStatus(volume).lastCheckedAt, first);
});

test('生成器失败：current 不变，临时目录被删', async () => {
  const volume = tmp();
  const { ctx } = makeCtx(volume);
  await checkOnce(ctx);
  const before = target(volume);
  const failing = { ...ctx, latest: async () => '2026-12-02', run: async () => { throw new Error('boom'); } };
  await assert.rejects(checkOnce(failing), /boom/);
  assert.equal(target(volume), before);
  assert.deepEqual(releases(volume), [before]);
});

test('少文件、JSON 损坏、release 对不上：current 不变，临时目录被删', async () => {
  const cases = {
    少文件: fakeRun(undefined, (dir) => fs.rmSync(path.join(dir, 'gates.json'))),
    JSON损坏: fakeRun(undefined, (dir) => fs.writeFileSync(path.join(dir, 'lists.json'), '{oops')),
    release不一致: fakeRun('2026-11-30'),
  };
  for (const [name, run] of Object.entries(cases)) {
    const volume = tmp();
    const { ctx } = makeCtx(volume);
    await checkOnce(ctx);
    const before = target(volume);
    await assert.rejects(checkOnce({ ...ctx, latest: async () => '2026-12-02', run }), Error, name);
    assert.equal(target(volume), before, name);
    assert.deepEqual(releases(volume), [before], name);
  }
});

test('只留当前和上一份', async () => {
  const volume = tmp();
  const { ctx, clock } = makeCtx(volume);
  for (const release of ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04']) {
    clock.now += 86_400;
    await checkOnce({ ...ctx, latest: async () => release });
  }
  const left = releases(volume);
  assert.equal(left.length, 2);
  assert.ok(left[1].startsWith('2026-12-04'));
  assert.ok(left[0].startsWith('2026-12-03'));
  assert.equal(readStatus(volume).release, '2026-12-04');
});

test('DAILY_CHECK_TIME、ICONS_CHECK_TIME 回退、无效值退回 11:15', () => {
  assert.equal(dailyMinute({ DAILY_CHECK_TIME: '03:05' }), 3 * 60 + 5);
  assert.equal(dailyMinute({ ICONS_CHECK_TIME: '11:20' }), 11 * 60 + 20);
  assert.equal(dailyMinute({ DAILY_CHECK_TIME: '04:00', ICONS_CHECK_TIME: '11:20' }), 4 * 60);
  assert.equal(dailyMinute({ DAILY_CHECK_TIME: 'noon', ICONS_CHECK_TIME: '06:30' }), 6 * 60 + 30);
  for (const bad of ['25:00', '12:60', 'noon', '']) {
    assert.equal(dailyMinute({ DAILY_CHECK_TIME: bad, ICONS_CHECK_TIME: bad }), 11 * 60 + 15, bad);
  }
  assert.equal(dailyMinute({}), 11 * 60 + 15);
});

test('下次时间：点前、正好在点上、跨日', () => {
  const minute = 11 * 60 + 15;
  assert.equal(secondsUntil(DAY + 10 * 3600, minute), 75 * 60);
  assert.equal(secondsUntil(DAY + 11 * 3600 + 15 * 60, minute), 86_400);
  assert.equal(secondsUntil(DAY + 12 * 3600, minute), 23 * 3600 + 15 * 60);
});

test('到点时 release 没变：每 30 分钟再查，最多 3 小时，然后放弃', async () => {
  const volume = tmp();
  const { ctx, clock } = makeCtx(volume);
  await checkOnce(ctx);
  clock.sleeps.length = 0;
  assert.equal(await cycle(ctx, { waitForNew: true }), 'unchanged');
  assert.equal(clock.sleeps.length, 6);
  assert.ok(clock.sleeps.every((ms) => ms === RETRY_WAIT_MS));
});

test('冷启动时 release 没变：不等', async () => {
  const volume = tmp();
  const { ctx, clock } = makeCtx(volume);
  await checkOnce(ctx);
  clock.sleeps.length = 0;
  assert.equal(await cycle(ctx, { waitForNew: false }), 'unchanged');
  assert.equal(clock.sleeps.length, 0);
});

test('等的过程中新 release 发布了：生成并停止等待', async () => {
  const volume = tmp();
  const { ctx, clock } = makeCtx(volume);
  await checkOnce(ctx);
  clock.sleeps.length = 0;
  let calls = 0;
  const waiting = { ...ctx, latest: async () => (++calls < 3 ? '2026-12-01' : '2026-12-02') };
  assert.equal(await cycle(waiting, { waitForNew: true }), 'generated');
  assert.equal(clock.sleeps.length, 2);
  assert.equal(readStatus(volume).release, '2026-12-02');
});

test('失败：30 分钟后重试，最多 3 次，然后等第二天；current 不动，错误记进 status', async () => {
  const volume = tmp();
  const { ctx, clock } = makeCtx(volume);
  await checkOnce(ctx);
  const before = target(volume);
  clock.sleeps.length = 0;
  let attempts = 0;
  const failing = {
    ...ctx,
    latest: async () => '2026-12-02',
    run: async () => {
      attempts += 1;
      throw new Error('boom');
    },
  };
  assert.equal(await cycle(failing, { waitForNew: true }), 'failed');
  assert.equal(attempts, GENERATE_RETRIES + 1);
  assert.equal(clock.sleeps.length, GENERATE_RETRIES);
  assert.equal(target(volume), before);
  assert.match(readStatus(volume).lastError, /boom/);
});

test('常驻：冷启动一次，之后每天在设定的时间', async () => {
  const volume = tmp();
  const { ctx, clock } = makeCtx(volume);
  let latestCalls = 0;
  await runForever({ ...ctx, latest: async () => { latestCalls += 1; return '2026-12-01'; } }, 11 * 60 + 15, 2);
  // 冷启动 1 次；到点 2 次，每次 release 没变，各等 6 轮再查，每轮查一次
  assert.ok(latestCalls >= 3);
  assert.equal(clock.sleeps[0], 75 * 60 * 1000, '第一次等到当天 11:15');
});

test('每轮检查完打包一次地图模型；失败只记日志，不影响索引的状态', async () => {
  const volume = tmp();
  const logs = [];
  const dirs = [];
  const { ctx } = makeCtx(volume, { log: (line) => logs.push(line) });
  const pack = async ({ outDir }) => {
    assert.ok(fs.existsSync(currentDir(volume)), '索引先切换好');
    dirs.push(path.relative(volume, outDir));
    throw new Error('exited with 1');
  };
  await runForever({ ...ctx, pack }, 11 * 60 + 15, 2);
  assert.deepEqual(dirs, ['models', 'models', 'models'], '冷启动一次，两天各一次');
  assert.ok(logs.includes('map models failed: exited with 1'));
  assert.equal(readStatus(volume).lastError, null);
  await packModels(ctx);
});

test('健康检查看上次成功检查，36 小时内才算健康', async () => {
  const volume = tmp();
  assert.equal(healthy(volume, Date.now()), false, '还没有任何状态');
  const { ctx, clock } = makeCtx(volume);
  await checkOnce(ctx);
  const checked = clock.now * 1000;
  assert.equal(healthy(volume, checked + 35 * 3600 * 1000), true);
  assert.equal(healthy(volume, checked + 37 * 3600 * 1000), false);
});

test('向 SDE 站问版本：非 200 或没有 release 都报错', async () => {
  const fx = await startFixture({ release: '2026-12-05' });
  try {
    assert.equal(await fetchLatestRelease(fx.base), '2026-12-05');
    await assert.rejects(fetchLatestRelease(fx.base, 'nope'), /HTTP 404/);
  } finally {
    await fx.close();
  }
});

// ---- 用真正的生成脚本对着假 SDE 服务 ----

test('真实生成脚本：产出全部文件，每次正好 40 个请求；取不到客户端文件时矿石和副本沿用上一份', async () => {
  const fx = await startFixture();
  withoutClient(fx);
  const volume = tmp();
  try {
    const { ctx } = makeCtx(volume, {
      latest: () => fetchLatestRelease(fx.base),
      run: ({ outDir }) => runGenerator({ script, base: fx.base, outDir }),
    });
    assert.equal(await checkOnce(ctx), 'generated');
    for (const name of FILES) assert.ok(fs.existsSync(path.join(currentDir(volume), name)), name);
    assert.equal(readStatus(volume).release, '2026-12-01');
    // latest 1 次（检查）+ 生成脚本里的 39 个 GET（latest 1 次 + 37 个 .jsonl + 客户端清单 1 次，404 不重试）= 40
    assert.equal(fx.requests(), 40);
    // 任务里有 U+2028，整条记录要读得到
    const arcs = JSON.parse(fs.readFileSync(path.join(currentDir(volume), 'epic-arcs.json'), 'utf8'));
    assert.match(JSON.stringify(arcs), /"Mission"/);
    for (const [name, key] of [['map-ore.json', 'systems'], ['belt-ores.json', 'belts']]) {
      const file = path.join(currentDir(volume), name);
      const made = JSON.parse(fs.readFileSync(file, 'utf8'));
      assert.deepEqual([made.client, made[key]], [0, []], name);
      fs.writeFileSync(file, JSON.stringify({ client: 7, [key]: [[1, 2, 3]] }));
    }
    // 怪的数值只来自 SDE，没有客户端数据也有
    const npcs = JSON.parse(fs.readFileSync(path.join(currentDir(volume), 'dungeon-npcs.json'), 'utf8'));
    assert.equal(npcs.release, '2026-12-01');
    // 副本：没有客户端数据时是空的，有上一份就 33 个文件一起沿用
    const dungeonFiles = FILES.filter((name) => /^dungeon(?:s|-rooms-\d+)\.json$/.test(name));
    assert.equal(dungeonFiles.length, 33);
    for (const name of dungeonFiles) {
      const file = path.join(currentDir(volume), name);
      assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).client, 0, name);
      fs.writeFileSync(file, JSON.stringify({ client: 7 }));
    }
    fx.release = '2026-12-02';
    const run = ({ outDir }) =>
      runGenerator({ script, base: fx.base, outDir, previousDir: currentDir(volume) });
    assert.equal(await checkOnce({ ...ctx, run }), 'generated');
    for (const name of ['map-ore.json', 'belt-ores.json', ...dungeonFiles]) {
      assert.equal(JSON.parse(fs.readFileSync(path.join(currentDir(volume), name), 'utf8')).client, 7);
    }
  } finally {
    await fx.close();
  }
});

test('真实生成脚本：某个文件返回 500，current 不变', async () => {
  const fx = await startFixture();
  withoutClient(fx);
  const volume = tmp();
  try {
    const { ctx } = makeCtx(volume, {
      latest: () => fetchLatestRelease(fx.base),
      run: ({ outDir }) => runGenerator({ script, base: fx.base, outDir }),
    });
    await checkOnce(ctx);
    const before = target(volume);
    fx.release = '2026-12-02';
    fx.failFile = 'blueprints';
    await assert.rejects(checkOnce(ctx), /generator exited with 1/);
    assert.equal(target(volume), before);
    assert.deepEqual(releases(volume), [before]);
  } finally {
    await fx.close();
  }
});

test('真实生成脚本：物品数不够，脚本退出 1，坏文件不会被切换', async () => {
  const fx = await startFixture({ shortTypes: true });
  withoutClient(fx);
  const volume = tmp();
  try {
    const { ctx } = makeCtx(volume, {
      latest: () => fetchLatestRelease(fx.base),
      run: ({ outDir }) => runGenerator({ script, base: fx.base, outDir }),
    });
    await assert.rejects(checkOnce(ctx), /generator exited with 1/);
    assert.ok(!fs.existsSync(path.join(volume, 'current')));
    assert.deepEqual(fs.existsSync(path.join(volume, 'releases')) ? releases(volume) : [], []);
  } finally {
    await fx.close();
  }
});

test('generateAndSwitch 直接用：id 带 release 和时间戳', async () => {
  const volume = tmp();
  const { ctx } = makeCtx(volume);
  const id = await generateAndSwitch(ctx, '2026-12-09');
  assert.match(id, /^2026-12-09-\d{8}T\d{6}Z$/);
});
