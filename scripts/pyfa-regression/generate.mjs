// 生成 PyFa 对拍夹具（src/modules/fitting/domain/__tests__/fixtures/pyfa/cases.json）。
//
//   node scripts/pyfa-regression/generate.mjs pull  <缓存目录>
//     从 zKill 的文档接口按空间和舰船类别拉损失记录，转成 EFT，存进缓存目录。
//   node scripts/pyfa-regression/generate.mjs build <PyFa 源码目录> <缓存目录>
//     按功能标签挑装配、生成条件，调 PyFa 算答案，写出夹具。
//   node scripts/pyfa-regression/generate.mjs structures <PyFa 源码目录> <缓存目录>
//     按固定种子给每种 Upwell 建筑随机装配，写出 structures.json（不需要先 pull，需要 public/sde）。
//   node scripts/pyfa-regression/generate.mjs boosts <PyFa 源码目录> <缓存目录>
//     从 cases.json 的装配里挑一批，加上标准指挥加成和提供加成的装配，写出 boosts.json。
//   node scripts/pyfa-regression/generate.mjs environments <PyFa 源码目录> <缓存目录>
//     同上，加上天象等环境效果，写出 environments.json。
//
// 详见同目录 README.md。
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const fixtureDir = join(root, 'src/modules/fitting/domain/__tests__/fixtures/pyfa');
const [command, ...args] = process.argv.slice(2);

async function loadEngine() {
  const base = join(root, 'node_modules/@eveshipfit/');
  const engine = await import(pathToFileURL(join(base, 'dogma-engine/esf_dogma_engine.js')).href);
  await engine.default({ module_or_path: readFileSync(join(base, 'dogma-engine/esf_dogma_engine_bg.wasm')) });
  engine.load_sde(new Uint8Array(readFileSync(join(base, 'sde-pyfa/dist/sde.dat'))));
  return engine;
}

// 用户在哪里用这些计算：深渊 PvE、虫洞、00 舰队、高安任务和采矿、低安小规模
const QUERIES = [
  ...[25, 324, 420, 1305, 26, 358, 963, 419, 1201, 27].map((g) => ['abyssal', g]),
  ...[963, 900, 27, 485, 547, 832, 358, 1305, 894, 898].map((g) => ['w-space', g]),
  ...[540, 832, 358, 541, 894, 1538, 659, 30, 4594, 1534, 1972, 906, 833].map((g) => ['nullsec', g]),
  ...[27, 900, 463, 543, 1201, 419].map((g) => ['highsec', g]),
  ...[25, 324, 420, 26, 358, 1305, 893, 831].map((g) => ['lowsec', g]),
];
// 深渊装备（突变）：贵的损失里最常见。按舰船类别拉价值 10 亿以上的损失，只用来补突变装配
/** 手写的补充装配：zKill 上很少见到这些模块开着的损失 */
const EXTRA_FITS = {
  'extra-orca': [
    '[Orca, extra]',
    'Large Industrial Core I',
    'Shield Command Burst II',
    'Mining Foreman Burst II',
    'Large Remote Shield Booster II',
    '',
    'Large Shield Extender II',
    'Large Shield Extender II',
    'Multispectrum Shield Hardener II',
    'Multispectrum Shield Hardener II',
    '',
    'Damage Control II',
    'Power Diagnostic System II',
    '',
    'Medium Core Defense Field Extender II',
    'Medium Core Defense Field Extender II',
    'Medium Core Defense Field Extender II',
    '',
  ].join('\n'),
  'extra-rorqual': [
    '[Rorqual, extra]',
    'Capital Industrial Core II',
    'Shield Command Burst II',
    'Mining Foreman Burst II',
    '',
    'Capital Shield Extender II',
    'Multispectrum Shield Hardener II',
    'Multispectrum Shield Hardener II',
    'Capital Shield Booster II',
    '',
    'Damage Control II',
    'Power Diagnostic System II',
    '',
    'Large Core Defense Field Extender II',
    'Large Core Defense Field Extender II',
    'Large Core Defense Field Extender II',
    '',
  ].join('\n'),
  'extra-reaper': [
    '[Avatar, extra]',
    "'Divine Harvest' Electromagnetic Reaper",
    '',
    'Capital Cap Battery II',
    '',
    'Capital Armor Repairer II',
    'Damage Control II',
    'Reactive Armor Hardener',
    '',
  ].join('\n'),
};

const RICH_QUERIES = [25, 324, 26, 358, 894, 906, 833, 540, 27, 900, 963, 1305, 419, 898].map((g) => [
  'rich',
  g,
]);
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

async function zkill(cacheDir, path) {
  const file = join(cacheDir, `${path.replace(/\//g, '_')}.json`);
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8'));
  for (let attempt = 0; attempt < 4; attempt++) {
    const response = await fetch(`https://zkillboard.com/api/${path}`, {
      headers: { 'User-Agent': 'eve-multitool fitting regression generator', 'Accept-Encoding': 'gzip' },
    });
    if (response.status === 429) {
      await sleep(Number(response.headers.get('retry-after') ?? 10) * 1000);
      continue;
    }
    if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
    const body = await response.json();
    writeFileSync(file, JSON.stringify(body));
    await sleep(1500); // 一次一个请求，留出间隔
    return body;
  }
  throw new Error(`${path}: too many retries`);
}

async function pull(cacheDir) {
  mkdirSync(cacheDir, { recursive: true });
  const engine = await loadEngine();
  const fits = [];
  const seen = new Set();
  for (const [space, group] of [...QUERIES, ...RICH_QUERIES]) {
    const path =
      space === 'rich' ? `losses/groupID/${group}/iskValue/1000000000/` : `losses/${space}/groupID/${group}/`;
    const list = await zkill(cacheDir, path);
    for (const killmail of list) {
      const { killmail_id: id, victim } = killmail;
      if (seen.has(id) || !victim?.items?.length) continue;
      try {
        const eft = engine.save_eft(engine.load_esi_killmail({ killmail_id: id, victim }));
        seen.add(id);
        fits.push({ id: `${space}-${id}`, space, group, ship: victim.ship_type_id, eft });
      } catch {
        // 引擎不认识的物品（新物品、特殊船）跳过
      }
    }
  }
  // 太空舱损失里的植入体（flag 89），给随机条件用
  const implantSets = [];
  for (const space of ['nullsec', 'w-space', 'lowsec', 'highsec']) {
    for (const killmail of await zkill(cacheDir, `losses/${space}/groupID/29/`)) {
      const set = [...new Set((killmail.victim?.items ?? []).filter((i) => i.flag === 89).map((i) => i.item_type_id))];
      if (set.length >= 2) implantSets.push(set);
    }
  }
  writeFileSync(join(cacheDir, 'pool.json'), JSON.stringify({ fits, implantSets }));
  console.log(`fits ${fits.length}, implant sets ${implantSets.length}`);
}

// 功能标签：每个标签至少挑 TARGET 套
const TAGS = {
  capBooster: /Capacitor Booster.*,/, rah: /Reactive Armor Hardener/, precursor: /Entropic Disintegrator/,
  vorton: /Vorton/, lance: /Disruptive Lance/, doomsday: /Doomsday/, laser: /Pulse Laser|Beam Laser|Tachyon/,
  hybrid: /Blaster|Railgun|Neutron|Electron|Ion /, projectile: /AutoCannon|Artillery|Repeating Cannon|Howitzer/,
  missile: /Missile Launcher|Torpedo Launcher|Rocket Launcher|Rapid (Light|Heavy|Torpedo)|Cruise/,
  bastion: /Bastion Module/, siege: /Siege Module/, triage: /Triage Module/, burst: /Command Burst/,
  remoteRep: /Remote (Armor Repairer|Shield Booster)|Remote Capacitor/, neut: /Energy Neutralizer/, nos: /Nosferatu/,
  ancillary: /Ancillary (Shield Booster|Armor Repairer|Remote)/, armorRep: /Armor Repairer/, shieldBoost: /Shield Booster/,
  smartbomb: /Smartbomb/, mjd: /Micro Jump Drive/, mwd: /Microwarpdrive/, ab: /Afterburner/, cloak: /Cloaking Device/,
  ewar: /ECM|Sensor Dampener|Tracking Disruptor|Guidance Disruptor|Target Painter/, web: /Stasis Webifier|Stasis Grappler/,
  point: /Warp Scrambler|Warp Disruptor/, bomb: /Bomb Launcher/, defender: /Defender Launcher/,
  mjfg: /Micro Jump Field Generator/, wdfg: /Warp Disruption Field Generator/, ehe: /Emergency Hull Energizer/,
  entosis: /Entosis Link/, damageControl: /Damage Control/,
  hardener: /Hardener|Energized|Membrane|Adaptive Invulnerability|Multispectrum Shield/,
  scripts: /Script/, drugs: /^(.*(Booster|Dose).*) x\d+$/m, mining: /Miner|Strip Miner|Mining Laser|Ice Harvester/,
  fighterSupport: /Fighter Support Unit|Fighter Hangar/, probes: /Probe Launcher/,
};
const GROUP_TAGS = { 1305: 't3d', 963: 't3c', 547: 'carrier', 659: 'super', 1538: 'fax', 30: 'titan', 4594: 'lancer', 900: 'marauder', 485: 'dread' };
const DRONE = /^(Hobgoblin|Hammerhead|Ogre|Warrior|Valkyrie|Berserker|Acolyte|Infiltrator|Praetor|Hornet|Vespa|Wasp|Curator|Gecko|Augmented|Integrated|Garde|Bouncer|Warden|.*Maintenance Bot|(Imperial|Caldari|Federation|Republic) Navy \w+)[^\n]* x\d+$/m;
const FIGHTER = /^(Templar|Dragonfly|Firbolg|Einherji|Gram|Cyclops|Tyrfing|Malleus|Mantis|Locust|Satyr|Ametat|Antaeus|Shadow|Dromi|Scarab|Siren|Termite|Equite|Gungnir|Hel)[^\n]* x\d+$/m;

function tagsOf(fit) {
  const tags = new Set([`space:${fit.space}`, `group:${fit.group}`]);
  for (const [tag, pattern] of Object.entries(TAGS)) if (pattern.test(fit.eft)) tags.add(tag);
  if (GROUP_TAGS[fit.group]) tags.add(GROUP_TAGS[fit.group]);
  if (DRONE.test(fit.eft)) tags.add('drones');
  if (FIGHTER.test(fit.eft) && [547, 659, 1538, 30].includes(fit.group)) tags.add('fighters');
  // 深渊装备在击杀记录里是「Abyssal 加成装置」「50MN Abyssal Microwarpdrive」这样的类型名
  for (const match of fit.eft.matchAll(/^([^,\n]*\bAbyssal\b[^,\n]*?)(?: x\d+)?(?:,|$)/gm)) {
    if (/Corruption|Crate/.test(match[1])) continue;
    tags.add('mutated');
    tags.add(`abyssal:${match[1].replace(/\bAbyssal /, '')}`);
  }
  return tags;
}

function choose(pool, target = 12, perGroup = 6, perHull = 3) {
  const count = {};
  const perShip = {};
  const chosen = [];
  const need = (tag) => (count[tag] ?? 0) < (tag.includes(':') ? perGroup : target);
  for (;;) {
    let best = null;
    let bestScore = 0;
    for (const fit of pool) {
      if (fit.picked || (perShip[fit.ship] ?? 0) >= perHull) continue;
      let score = 0;
      for (const tag of fit.tags) if (need(tag)) score += tag.includes(':') ? 1 : 3;
      if (score > bestScore) {
        best = fit;
        bestScore = score;
      }
    }
    if (!best) return { chosen, count };
    best.picked = true;
    chosen.push(best);
    perShip[best.ship] = (perShip[best.ship] ?? 0) + 1;
    for (const tag of best.tags) count[tag] = (count[tag] ?? 0) + 1;
  }
}

const RACK_CODE = { high: 'h', medium: 'm', low: 'l', rig: 'r', subsystem: 's', service: 'v' };
const STATE_CODE = { offline: 'f', online: 'o', active: 'a', overload: 'h' };

const PROFILES = [
  [1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1],
  [0, 1828, 7413, 0], [5067, 4214, 0, 0], [1838, 562, 2215, 3838], [0, 615, 0, 385], [1472, 1472, 1384, 1384],
  [0, 10, 14, 0], [17.7, 17.7, 0, 0],
];

function build(pyfaDir, cacheDir) {
  const { fits, implantSets } = JSON.parse(readFileSync(join(cacheDir, 'pool.json'), 'utf8'));
  const tagged = fits.map((fit) => ({ ...fit, tags: tagsOf(fit) }));
  // 主体：不含突变装备的装配（突变的另外挑，见下）
  const pool = tagged.filter((fit) => !fit.tags.has('mutated') && fit.space !== 'rich');
  const { chosen, count } = choose(pool);
  let seed = 12345;
  const random = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const pick = (list) => list[Math.floor(random() * list.length)];
  const cases = [];
  for (const fit of chosen) {
    cases.push({ id: `${fit.id}#base`, eft: fit.eft, cfg: { seed: 1 } });
    const drugs = [...fit.eft.matchAll(/^(.*(?:Booster|Dose)[^\n]*?) x\d+$/gm)].map((match) => match[1]).slice(0, 3);
    for (let variant = 1; variant <= 2; variant++) {
      cases.push({
        id: `${fit.id}#v${variant}`,
        eft: fit.eft,
        cfg: {
          seed: Math.floor(random() * 1e9),
          damage: pick(PROFILES),
          states: 'random',
          skills: pick(['all5', 'all4', 'all3', 'random', 'random']),
          security: pick([0, 0, 5, 2.5, -4]),
          implants: random() < 0.6 ? pick(implantSets) : [],
          boosters: drugs.map((name) => ({ name, side: pick(['none', 'all', 'random']) })),
          drones: random() < 0.5 ? 'random' : 'max',
          mode: fit.group === 1305 ? variant : null,
        },
      });
    }
  }
  // 突变装配：每种深渊装备至少 4 套，突变属性由 pyfa_stats.py 按种子随机（同一套装配的三个用例相同）
  const mutated = choose(
    tagged
      .filter((fit) => fit.tags.has('mutated'))
      .map((fit) => ({ ...fit, tags: new Set([...fit.tags].filter((tag) => tag.startsWith('abyssal:'))) })),
    0,
    4,
    2,
  );
  for (const [tag, n] of Object.entries(mutated.count)) count[tag] = (count[tag] ?? 0) + n;
  for (const fit of mutated.chosen) {
    const mutate = Math.floor(random() * 1e9);
    cases.push({ id: `${fit.id}#base`, eft: fit.eft, cfg: { seed: 1, mutate } });
    for (let variant = 1; variant <= 2; variant++) {
      cases.push({
        id: `${fit.id}#v${variant}`,
        eft: fit.eft,
        cfg: {
          seed: Math.floor(random() * 1e9),
          mutate,
          damage: pick(PROFILES),
          states: 'random',
          skills: pick(['all5', 'all4', 'random']),
          security: 0,
          drones: random() < 0.5 ? 'random' : 'max',
        },
      });
    }
  }
  // zKill 上很少见的开启特效模块（工业核心、收割者末日），手写几套补上，只算基准一次
  for (const [id, eft] of Object.entries(EXTRA_FITS)) {
    cases.push({ id: `${id}#base`, eft, cfg: { seed: 1 } });
    count.extra = (count.extra ?? 0) + 1;
  }
  writeFixture(pyfaDir, cacheDir, cases, 'cases.json');
  console.log(`tags ${Object.entries(count).sort().map(([tag, n]) => `${tag}:${n}`).join(' ')}`);
}

/** 调 PyFa 算出 cases 的答案，写成夹具 */
function writeFixture(pyfaDir, cacheDir, cases, fixtureName, graphs) {
  const casesFile = join(cacheDir, 'cases.json');
  const resultsFile = join(cacheDir, 'results.json');
  writeFileSync(casesFile, JSON.stringify(graphs ? { cases, graphs } : cases));
  execFileSync('uv', ['run', '--no-default-groups', 'python', join(here, 'pyfa_stats.py'), '.', casesFile, resultsFile], {
    cwd: pyfaDir,
    stdio: 'inherit',
  });
  const output = JSON.parse(readFileSync(resultsFile, 'utf8'));
  const results = graphs ? output.cases : output;
  const skillIDs = [...new Set(results.flatMap((result) => Object.keys(result.skills ?? {})).map(Number))].sort((a, b) => a - b);
  const byId = Object.fromEntries(cases.map((entry) => [entry.id, entry]));
  const out = [];
  const efts = {};
  const fields = Object.keys(results.find((result) => result.stats).stats);
  const turretTypes = [...new Set(results.flatMap((result) => result.turrets ?? []))].sort((a, b) => a - b);
  const singleHitTypes = [...new Set(results.flatMap((result) => result.single_hit ?? []))].sort((a, b) => a - b);
  for (const result of results) {
    if (result.error) {
      console.warn(`skip ${result.id}: ${result.error}`);
      continue;
    }
    const levels = skillIDs.map((id) => result.skills[id] ?? 0);
    const uniform = levels.every((level) => level === levels[0]);
    const entry = byId[result.id];
    // 突变装配用 PyFa 实际算的那份（带突变属性）
    efts[result.id.split('#')[0]] = result.eft ?? entry.eft;
    Object.assign(efts, entry.extraEfts);
    out.push({
      id: result.id,
      damage: entry.cfg.damage ?? [1, 1, 1, 1],
      security: entry.cfg.security ?? 0,
      // 技能：全部同级时只记级别，否则按 skillIDs 的顺序每项一位数字
      skills: uniform ? levels[0] : levels.join(''),
      mode: result.mode,
      // 每个模块一段：槽位首字母 + 序号 + 状态首字母，例如 h0a = 高槽 0 激活
      ...(entry.boosts ? { boosts: entry.boosts } : {}),
      ...(entry.environment ? { environment: entry.environment } : {}),
      states: result.states.map(([rack, index, , state]) => `${RACK_CODE[rack]}${index}${STATE_CODE[state]}`).join(' '),
      drones: result.drones,
      fighters: result.fighters,
      implants: result.implants,
      boosters: result.boosters,
      // 按 fields 的顺序；10 位有效数字足够比较（容差是万分之一）
      expected: fields.map((key) => {
        const value = result.stats[key];
        return typeof value === 'number' ? Number(value.toPrecision(10)) : value;
      }),
    });
  }
  mkdirSync(fixtureDir, { recursive: true });
  const sdeVersion = JSON.parse(
    readFileSync(join(root, 'node_modules/@eveshipfit/sde-pyfa/package.json'), 'utf8'),
  ).version;
  const pyfaSde = Number(sdeVersion.split('.')[1]);
  writeFileSync(join(fixtureDir, fixtureName), `${JSON.stringify({ pyfaSde, skillIDs, turretTypes, singleHitTypes, fields, efts, cases: out, ...(graphs ? { graphs: solvedGraphs(graphs, output.graphs) } : {}) })}\n`);
  console.log(`cases ${out.length}`);
}

/** 伤害图取点的结果，算不出来的跳过 */
function solvedGraphs(graphs, results) {
  return graphs.flatMap((graph, index) => {
    const { values, error, trace } = results[index];
    if (error) {
      console.warn(`skip graph ${index}: ${error} ${trace}`);
      return [];
    }
    return [{ ...graph, values: values.map((value) => Number(value.toPrecision(8))) }];
  });
}

/** Upwell 建筑：击杀记录很少，按索引里的限制随机装满，再随机状态、技能和伤害类型 */
function structures(pyfaDir, cacheDir) {
  mkdirSync(cacheDir, { recursive: true });
  const { types } = JSON.parse(readFileSync(join(root, 'public/sde/fitting-index.json'), 'utf8'));
  const names = new Map(
    JSON.parse(readFileSync(join(root, 'public/sde/types-search.json'), 'utf8')).types.map(([id, name]) => [id, name]),
  );
  // 建筑：typeID、分组、改装件尺寸、[高, 中, 低, 改装, 服务]、[轻型, 支援, 重型] 发射管
  const HULLS = [
    [35825, 1404, 2, [3, 2, 1, 3, 3], [0, 0, 0]], [35826, 1404, 3, [4, 3, 2, 3, 5], [3, 3, 0]],
    [35827, 1404, 4, [6, 4, 3, 3, 6], [5, 4, 2]], [35832, 1657, 2, [4, 4, 3, 3, 3], [3, 1, 0]],
    [35833, 1657, 3, [6, 5, 4, 3, 5], [5, 2, 2]], [35834, 1657, 4, [8, 6, 5, 3, 7], [5, 5, 5]],
    [35835, 1406, 2, [3, 3, 1, 3, 3], [0, 0, 0]], [35836, 1406, 3, [5, 4, 3, 3, 5], [3, 3, 0]],
    [40340, 1657, 4, [8, 8, 6, 3, 8], [5, 5, 5]], [47512, 1657, 3, [7, 5, 4, 3, 7], [5, 2, 2]],
    [47513, 1657, 3, [7, 5, 4, 3, 7], [5, 2, 2]], [47514, 1657, 3, [7, 5, 4, 3, 7], [5, 2, 2]],
    [47515, 1657, 3, [7, 5, 4, 3, 7], [5, 2, 2]], [47516, 1657, 3, [7, 5, 4, 3, 7], [5, 2, 2]],
  ];
  const SERVICE_GROUPS = new Set([1415, 1321, 1322, 1324, 1887]);
  const FIGHTER_GROUPS = [4777, 4778, 4779];
  // 发射器分组 → 弹药
  const CHARGES = {
    1327: ['Standup Super-heavy Torpedo', 'Standup XL Cruise Missile'],
    1562: ['Standup Cruise Missile', 'Standup Heavy Missile', 'Standup Light Missile'],
    1328: ['Standup Heavy Guided Bomb', 'Standup Light Guided Bomb'],
  };
  let seed = 20250;
  const random = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const pick = (list) => list[Math.floor(random() * list.length)];
  const list = (value) => (Array.isArray(value) ? value.filter(Boolean) : []);
  const cases = [];
  for (const [hull, group, size, slots, tubes] of HULLS) {
    const allowed = types.filter((row) => {
      if (row[1] !== 66 || (!row[4] && !SERVICE_GROUPS.has(row[2]))) return false;
      const [ships, groups] = [list(row[9]), list(row[10])];
      return (!ships.length && !groups.length) || ships.includes(hull) || groups.includes(group);
    });
    for (let index = 0; index < 3; index++) {
      const lines = [];
      slots.forEach((count, rack) => {
        const pool = allowed.filter((row) =>
          rack === 4 ? SERVICE_GROUPS.has(row[2]) : row[5] === rack + 1 && (rack !== 3 || row[11] === size),
        );
        for (let slot = 0; slot < count; slot++) {
          const row = pick(pool);
          const charge = CHARGES[row[2]] ? `, ${pick(CHARGES[row[2]])}` : '';
          lines.push(`${names.get(row[0])}${charge}`);
        }
        lines.push('');
      });
      FIGHTER_GROUPS.forEach((fighterGroup, kind) => {
        const pool = types.filter((row) => row[2] === fighterGroup);
        for (let tube = 0; tube < Math.min(tubes[kind], 2); tube++) lines.push(`${names.get(pick(pool)[0])} x3`);
      });
      const id = `structure-${hull}-${index}`;
      const eft = [`[${names.get(hull)}, ${id}]`, ...lines, ''].join('\n');
      cases.push({ id: `${id}#base`, eft, cfg: { seed: 1 } });
      cases.push({
        id: `${id}#v1`,
        eft,
        cfg: {
          seed: Math.floor(random() * 1e9),
          damage: pick(PROFILES),
          states: 'random',
          skills: pick(['all4', 'all3', 'random', 'random']),
        },
      });
    }
  }
  writeFixture(pyfaDir, cacheDir, cases, 'structures.json');
}

/** 固定种子的随机数 */
function randomizer(start) {
  let seed = start;
  const random = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  return { random, pick: (list) => list[Math.floor(random() * list.length)] };
}

/** 从已有夹具里每种舰船取一套不带突变的装配 */
function hullFits() {
  const { efts } = JSON.parse(readFileSync(join(fixtureDir, 'cases.json'), 'utf8'));
  const seen = new Set();
  return Object.entries(efts).filter(([, eft]) => {
    const hull = /^\[([^,]+),/.exec(eft)[1];
    if (seen.has(hull) || /^\[1\] /m.test(eft)) return false;
    seen.add(hull);
    return true;
  });
}

/** 指挥加成：每种标准加成至少几次，另外由装着指挥脉冲波的装配提供 */
async function boosts(pyfaDir, cacheDir) {
  mkdirSync(cacheDir, { recursive: true });
  const { LINK_CATEGORIES } = await import(pathToFileURL(join(root, 'src/modules/fitting/domain/boosts.ts')).href);
  const { random, pick } = randomizer(4242);
  const { efts } = JSON.parse(readFileSync(join(fixtureDir, 'cases.json'), 'utf8'));
  const boosters = Object.keys(efts).filter((id) => /Command Burst I+, .+ Charge|Mining Foreman Burst I+, /.test(efts[id]));
  const targets = hullFits();
  const keys = LINK_CATEGORIES.flatMap((category) => [category.key, ...category.links.map((link) => link.key)]);
  const link = (key) => ({ link: key, strength: Math.floor(random() * 6), mindlink: random() < 0.5 });
  const cases = [];
  const add = (index, entry) => {
    const [id, eft] = targets[index % targets.length];
    cases.push({
      id: `${id}#boost${index}`,
      eft,
      boosts: entry,
      extraEfts: Object.fromEntries(entry.fits.map((fit) => [fit, efts[fit]])),
      cfg: {
        seed: index,
        links: entry.links.map((item) => ({ type: item.link, strength: item.strength, mindlink: item.mindlink })),
        boosters_fits: entry.fits.map((fit) => efts[fit]),
      },
    });
  };
  keys.forEach((key, index) => add(index, { links: [link(key)], fits: [] }));
  // 几条叠在一起：同类取最强
  for (let index = 0; index < 30; index++) {
    const links = Array.from({ length: Math.floor(random() * 4) }, () => link(pick(keys)));
    add(keys.length + index, { links, fits: [pick(boosters), ...(random() < 0.4 ? [pick(boosters)] : [])] });
  }
  writeFixture(pyfaDir, cacheDir, cases, 'boosts.json');
}

/** 环境效果：每种（每个等级）各用三艘不同的船，再加一批天象和指挥加成叠在一起的 */
async function environments(pyfaDir, cacheDir) {
  mkdirSync(cacheDir, { recursive: true });
  const load = (path) => import(pathToFileURL(join(root, 'src/modules/fitting/domain', path)).href);
  const { ENVIRONMENT_GROUPS } = await load('environments.ts');
  const { LINK_CATEGORIES } = await load('boosts.ts');
  const { random, pick } = randomizer(777);
  const targets = hullFits();
  const cases = [];
  const add = (environment, links = []) => {
    const [id, eft] = targets[cases.length % targets.length];
    cases.push({
      id: `${id}#env${cases.length}`,
      eft,
      environment,
      ...(links.length > 0 ? { boosts: { links, fits: [] } } : {}),
      cfg: {
        seed: cases.length,
        environment,
        links: links.map((item) => ({ type: item.link, strength: item.strength, mindlink: item.mindlink })),
      },
    });
  };
  const ids = (key) => ENVIRONMENT_GROUPS.find((group) => group.key === key).options.map((option) => option.typeID);
  for (let round = 0; round < 3; round++) {
    for (const group of ENVIRONMENT_GROUPS) for (const option of group.options) add([option.typeID]);
  }
  for (let index = 0; index < 40; index++) {
    add(
      [pick(ids('wormhole'))],
      [0, 1].map(() => ({ link: pick(LINK_CATEGORIES).key, strength: Math.floor(random() * 6), mindlink: random() < 0.5 })),
    );
  }
  writeFixture(pyfaDir, cacheDir, cases, 'environments.json');
}

/** 伤害图：各种武器的装配互相当目标，另外打预设目标，随机取距离、速度、角度和选项 */
function graphs(pyfaDir, cacheDir) {
  mkdirSync(cacheDir, { recursive: true });
  const { random, pick } = randomizer(31337);
  const { efts } = JSON.parse(readFileSync(join(fixtureDir, 'cases.json'), 'utf8'));
  const plain = Object.entries(efts).filter(([, eft]) => !/^\[1\] /m.test(eft));
  // 每种对伤害图有影响的装备都挑几套，其余按舰船各取一套
  const FEATURES = [
    /Stasis (Webifier|Grappler)/, /Target Painter/, /Warp Scrambler/, /Warp Disruption Field Generator.*, /, /Smartbomb/,
    /Bomb Launcher/, /Breacher Pod/, /Vorton/, /Doomsday|Lance|Reaper|Bosonic/, /Entropic Disintegrator/, /Auto-Targeting/,
    /Torpedo Launcher/, /Cruise Missile Launcher/, /Rocket Launcher/, /(Light|Heavy) Missile Launcher/, /Railgun/, /Pulse Laser/,
    /Berserker (SW|TP)-|Vespa|Warrior|Hobgoblin|Ogre|Garde|Curator|Bouncer|Warden|TP-/, /SW-\d+/,
    /(Templar|Dragonfly|Firbolg|Einherji|Siren|Dromi|Cenobite|Scarab|Ametat|Termite|Antaeus|Gungnir|Malleus|Tyrfing|Mantis|Cyclops) (I|II) x/,
  ];
  const chosen = new Map();
  for (const feature of FEATURES) {
    const pool = plain.filter(([id, eft]) => feature.test(eft) && !chosen.has(id));
    for (let index = 0; index < 8 && pool.length > 0; index++) {
      const [entry] = pool.splice(Math.floor(random() * pool.length), 1);
      chosen.set(entry[0], entry[1]);
    }
  }
  const hulls = hullFits().filter(([id]) => !chosen.has(id));
  for (let index = 0; index < hulls.length; index += 4) chosen.set(...hulls[index]);
  const cases = [...chosen].map(([id, eft], index) => ({
    id: `${id}#graph`,
    eft,
    cfg: { seed: index, drones: 'max', skills: index % 3 === 0 ? 'random' : 'all5' },
  }));
  const round = (value, digits = 2) => Number(value.toFixed(digits));
  const profile = () => ({
    resists: [0, 1, 2, 3].map(() => round(random() * 0.9)),
    speed: pick([0, 150, 1200, 3500]),
    signature: pick([null, 35, 125, 400, 3000]),
    radius: pick([0, 40, 300]),
    hp: pick([null, 5000, 200000]),
  });
  const list = cases.flatMap(({ id }) =>
    [0, 1, 2].map((variant) => {
      const reach = pick([3000, 15000, 40000, 120000]);
      return {
        attacker: id,
        target: variant === 0 ? profile() : pick(cases).id,
        resistMode: pick(['auto', 'auto', 'shield', 'armor', 'hull', 'weighted']),
        params: {
          ...(random() < 0.15 ? {} : { distance: Math.round(random() * reach) }),
          attackerSpeed: pick([0, 0.5, 1]),
          attackerAngle: pick([0, 90, 90, 210]),
          targetSpeed: pick([0, 0.5, 1, 1]),
          targetAngle: pick([0, 45, 90, 90]),
        },
        options: {
          resists: random() < 0.7,
          projected: random() < 0.7,
          lockRange: random() < 0.5,
          droneRange: random() < 0.5,
          drones: pick(['auto', 'auto', 'follow', 'stay']),
        },
        points: [
          ...[0, 1, 2, 3, 4].map(() => ['distance', pick(['dps', 'dps', 'volley']), Math.round(random() * reach)]),
          ...[0, 1].map(() => ['targetSpeed', 'dps', Math.round(random() * 3000)]),
          ...[0, 1].map(() => ['targetSignature', 'dps', Math.round(20 + random() * 800)]),
          ...['dps', 'volley', 'damage', 'damage'].map((metric) => ['time', metric, round(random() * 200, 1)]),
        ],
      };
    }),
  );
  writeFixture(pyfaDir, cacheDir, cases, 'graphs.json', list);
}

if (command === 'pull') await pull(args[0]);
else if (command === 'build') build(resolve(args[0]), resolve(args[1]));
else if (command === 'structures') structures(resolve(args[0]), resolve(args[1]));
else if (command === 'boosts') await boosts(resolve(args[0]), resolve(args[1]));
else if (command === 'environments') await environments(resolve(args[0]), resolve(args[1]));
else if (command === 'graphs') graphs(resolve(args[0]), resolve(args[1]));
else console.error('usage: generate.mjs pull <cache> | build <pyfa-src> <cache> | structures|boosts|environments|graphs <pyfa-src> <cache>');
