// 一次性脚本：给战报语料夹具补势力。从 zKill R2Z2 的按天完整归档取语料里出现的击杀，
// 生成 src/modules/battle-report/domain/__tests__/fixtures/battles/factions.json.gz。
//
// 按 zKill 的要求：描述性 User-Agent、gzip、一次一个文件、文件之间隔 3 秒，429 按 Retry-After 停。
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync, gzipSync } from 'node:zlib';

const DIR = join(
  dirname(fileURLToPath(import.meta.url)),
  '../src/modules/battle-report/domain/__tests__/fixtures/battles',
);
const UA = 'eve-multitool-fixtures (+https://github.com/steven-cmy/EVE-Multitool)';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const wanted = new Map(); // killmailID -> day (YYYYMMDD)
for (let n = 1; n <= 30; n += 1) {
  const file = join(DIR, `c${String(n).padStart(2, '0')}.json.gz`);
  const corpus = JSON.parse(gunzipSync(readFileSync(file)).toString('utf8'));
  for (const window of corpus.windows) {
    for (const kill of window.response.kills) {
      wanted.set(kill.killmailID, kill.time.slice(0, 10).replaceAll('-', ''));
    }
  }
}

const out = {};
for (const day of [...new Set(wanted.values())].sort()) {
  let response;
  for (;;) {
    response = await fetch(`https://r2z2.zkillboard.com/history/raw/${day}.json`, {
      headers: { 'User-Agent': UA, 'Accept-Encoding': 'gzip' },
    });
    if (response.status !== 429) break;
    const wait = Number(response.headers.get('retry-after')) || 3600;
    console.error(`429, waiting ${wait}s: ${await response.text()}`);
    await sleep(wait * 1000);
  }
  if (!response.ok) throw new Error(`${day}: HTTP ${response.status}`);
  let body = Buffer.from(await response.arrayBuffer());
  if (body[0] === 0x1f && body[1] === 0x8b) body = gunzipSync(body);
  const kills = JSON.parse(body.toString('utf8'));
  let found = 0;
  for (const [id, raw] of Object.entries(kills)) {
    if (!wanted.has(Number(id))) continue;
    const esi = raw.esi ?? raw;
    found += 1;
    out[id] = {
      v: esi.victim.faction_id ?? null,
      vc: esi.victim.character_id ?? null,
      a: esi.attackers.map((a) => [
        a.character_id ?? null,
        a.corporation_id ?? null,
        a.faction_id ?? null,
      ]),
    };
  }
  console.log(day, found);
  await sleep(3000);
}

const missing = [...wanted.keys()].filter((id) => !out[id]);
console.log(`covered ${wanted.size - missing.length}/${wanted.size}`, missing.slice(0, 20));
const sorted = Object.fromEntries(Object.entries(out).sort(([a], [b]) => a - b));
writeFileSync(join(DIR, 'factions.json.gz'), gzipSync(JSON.stringify(sorted), { level: 9 }));
