/**
 * 手动核对：把本地的过门路线和 ESI 的 POST /route/{origin}/{destination} 对比。不进 CI。
 *
 *   node scripts/check-esi-routes.mjs [起终点对数，默认 60]
 *
 * 跳数相同的路线可能有好几条，所以只比跳数和途中的低安、零安星系数，不比经过哪些星系。
 * - 最短 对 Shorter：跳数一样；
 * - 避开低安和零安 对 Safer（security_penalty 100）：跳数一样，途中低安和零安的合计（零安算两倍）也一样；
 * - 避开几个星系 对 avoid_systems：跳数一样。
 * 需要先有 public/sde（npm run sde:index）。请求逐个发，每个计入 routes 限额（15 分钟 3600）。
 */
import { readFileSync } from 'node:fs';
import { createServer } from 'vite';

const COMPATIBILITY_DATE = '2026-11-19';
const read = (name) =>
  JSON.parse(readFileSync(new URL(`../public/sde/${name}`, import.meta.url), 'utf8'));

const vite = await createServer({
  server: { middlewareMode: true },
  appType: 'custom',
  logLevel: 'error',
});
const { findRoute } = await vite.ssrLoadModule('/src/shared/route/routing.ts');
const { securityClass, unsafeWeight } = await vite.ssrLoadModule('/src/shared/route/security.ts');
const { buildGateGraph } = await vite.ssrLoadModule('/src/core/sde/gateRoute.ts');

const graph = buildGateGraph(read('gates.json').edges);
const rows = read('systems-search.json').systems;
const security = new Map(rows.map((row) => [row[0], row[4]]));
const nameOf = new Map(rows.map((row) => [row[0], row[1]]));
const classOf = (id) => securityClass(security.get(id) ?? 0);
const known = [...graph.keys()].filter((id) => id < 31_000_000);

async function esi([from, to], body) {
  const response = await fetch(`https://esi.evetech.net/route/${from}/${to}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Compatibility-Date': COMPATIBILITY_DATE,
      'User-Agent': 'route-check-script',
    },
    body: JSON.stringify(body),
  });
  if (response.status === 404) return undefined;
  if (!response.ok) throw new Error(`ESI ${response.status}: ${await response.text()}`);
  return (await response.json()).route;
}
const ours = ([from, to], mode, avoid) =>
  findRoute(graph, from, to, { mode, avoid, securityOf: (id) => security.get(id) ?? 0 });

/** 跳数，途中低安和零安的星系数（不算起点），和按权重的合计 */
const measure = (route) =>
  route && {
    jumps: route.length - 1,
    low: route.slice(1).filter((id) => classOf(id) === 'low').length,
    null: route.slice(1).filter((id) => classOf(id) === 'null').length,
    weight: route.slice(1).reduce((sum, id) => sum + unsafeWeight(security.get(id) ?? 0), 0),
  };
const text = (m) => (m ? `${m.jumps} 跳，低安 ${m.low}，零安 ${m.null}` : '走不通');

// 固定的起终点加上可重复的随机起终点
let seed = 20251225;
const pick = (list) => list[(seed = (seed * 48271) % 2147483647) % list.length];
const highs = known.filter((id) => classOf(id) === 'high');
const count = Number(process.argv[2]) || 60;
const pairs = [
  [30000142, 30002187],
  [30000142, 30002659],
  [30000142, 30004759],
  [30002187, 30002510],
];
while (pairs.length < count) {
  const list = pairs.length % 2 ? highs : known;
  pairs.push([pick(list), pick(list)]);
}

const checks = [
  {
    name: '最短 / Shorter',
    run: async (pair) => [ours(pair, 'shortest'), await esi(pair, { preference: 'Shorter' })],
    same: (a, b) => a.jumps === b.jumps,
  },
  ...[50, 100].map((penalty) => ({
    name: `避开低安和零安 / Safer ${penalty}`,
    run: async (pair) => [
      ours(pair, 'avoid'),
      await esi(pair, { preference: 'Safer', security_penalty: penalty }),
    ],
    same: (a, b) => a.jumps === b.jumps && a.weight === b.weight,
  })),
  {
    name: '避开星系 / avoid_systems',
    run: async (pair) => {
      const plain = ours(pair, 'shortest') ?? [];
      const avoid = plain.slice(1, -1).filter((_, index) => index % 4 === 1);
      return [
        ours(pair, 'shortest', new Set(avoid)),
        await esi(pair, { preference: 'Shorter', avoid_systems: avoid }),
      ];
    },
    same: (a, b) => a.jumps === b.jumps,
  },
];
let failed = false;
for (const { name, run, same } of checks) {
  const wrong = [];
  for (const pair of pairs) {
    const [mine, official] = (await run(pair)).map(measure);
    if (mine && official ? !same(mine, official) : !!mine !== !!official)
      wrong.push(
        `  ${pair.map((id) => nameOf.get(id)).join(' → ')}：本地 ${text(mine)}；ESI ${text(official)}`,
      );
  }
  failed ||= wrong.length > 0;
  console.log(`${name}：${pairs.length - wrong.length}/${pairs.length} 一致`);
  for (const line of wrong) console.log(line);
}
await vite.close();
process.exitCode = failed ? 1 : 0;
