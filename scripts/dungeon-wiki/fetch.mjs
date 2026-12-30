/**
 * 手动运行：node scripts/dungeon-wiki/fetch.mjs
 *
 * 取 EVE University Wiki 上副本页面的原文，写到 dungeon-wiki/。不进构建，不进 CI。
 * 中断了直接再跑一次，取过的不会重取；要全部重新取，加 --fresh。
 * 要先有 public/sde/dungeons.json（npm run sde:index）。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { collect } from './collect.mjs';
import { createClient, GAP, Refused, WIKI } from './wiki.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..');
/** 只给测试用：指向假的网站和临时文件夹 */
const base = process.env.WIKI_BASE || WIKI;
const outDir = path.resolve(process.env.WIKI_OUT_DIR || path.join(root, 'dungeon-wiki'));
const cacheDir = path.resolve(process.env.WIKI_CACHE_DIR || path.join(root, '.cache/dungeon-wiki'));
const listFile = process.env.WIKI_NAMES || path.join(root, 'public/sde/dungeons.json');
/** 只写这是什么程序、跑多快，不写个人信息 */
const agent = 'dungeon-wiki-fetch/1.0 (MediaWiki API client, run by hand, one request every 2 s)';

if (process.argv.includes('--fresh')) fs.rmSync(cacheDir, { recursive: true, force: true });

const list = JSON.parse(fs.readFileSync(listFile, 'utf8'));
const namesOf = (rows) => [...new Set(rows.map((row) => list.names[row[1]].en).filter(Boolean))];
if (!list.sites?.length) {
  console.error(`[wiki] ${listFile} has no sites, run npm run sde:index first`);
  process.exit(1);
}

const client = createClient({
  cacheDir,
  agent,
  base,
  gap: base === WIKI ? GAP : 0,
});
try {
  console.log(`[wiki] api: ${await client.open()}`);
  const { site, pages, templates, report } = await collect({
    client,
    names: { site: namesOf(list.sites), mission: namesOf(list.missions) },
  });
  fs.mkdirSync(outDir, { recursive: true });
  const write = (name, text) => fs.writeFileSync(path.join(outDir, name), text);
  const lines = (rows) => rows.map((row) => JSON.stringify(row)).join('\n') + '\n';
  write('pages.jsonl', lines(pages));
  write('templates.jsonl', lines(templates));
  write(
    'report.json',
    JSON.stringify({ wiki: base, fetchedAt: new Date().toISOString(), site, ...report }, null, 1) +
      '\n',
  );
  write(
    'LICENSE.md',
    `# Text from ${site?.name ?? 'EVE University Wiki'}

\`pages.jsonl\` and \`templates.jsonl\` are unmodified page sources from <${base}>.
They are not covered by this repository's GPL.

- Licence, as stated by the wiki: ${site?.text || '(not stated)'}${site?.url ? ` <${site.url}>` : ''}
- Authors: the contributors listed in each page's history. Every record has the page address and the revision number.
- Changes: none. Only a selection of pages is included.
`,
  );
  console.log(
    `[wiki] wrote ${outDir}: ${pages.length} pages (${report.withRatRows} with rat tables), ${templates.length} templates; ${client.counts.sent} requests, ${client.counts.cached} from cache`,
  );
  if (!site?.text) console.warn('[wiki] the wiki does not state a licence, tell the planner');
} catch (error) {
  if (!(error instanceof Refused)) throw error;
  console.error(`[wiki] the site refused, stopping: ${error.message}`);
  console.error('[wiki] do not work around this, report it');
  process.exitCode = 2;
}
