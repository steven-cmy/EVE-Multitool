/**
 * 读 EVE University Wiki 的副本页面原文：哪一间、第几波、刷什么怪、几只、打谁会触发、掉什么。
 * 只整理页面写了的，认不出的写法记进 `problems`，不猜。
 */

/** 模板的参数按最外层的 | 分开；{{…}} 和 [[…]] 里面的不算 */
export function splitArgs(text) {
  const out = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < text.length; i += 1) {
    const two = text.slice(i, i + 2);
    if (two === '{{' || two === '[[') {
      depth += 1;
      i += 1;
    } else if (two === '}}' || two === ']]') {
      depth -= 1;
      i += 1;
    } else if (text[i] === '|' && !depth) {
      out.push(text.slice(from, i));
      from = i + 1;
    }
  }
  return [...out, text.slice(from)];
}

/** `at` 处的 {{ 到哪里结束（}} 之后）；没有结束的返回 -1 */
function endOf(text, at) {
  let depth = 0;
  for (let i = at; i < text.length; i += 1) {
    const two = text.slice(i, i + 2);
    if (two === '{{') depth += 1;
    else if (two === '}}') depth -= 1;
    else continue;
    i += 1;
    if (!depth) return i + 1;
  }
  return -1;
}

const KEY = /^\s*([\w ]*?)\s*=([\s\S]*)$/;
/** { name, list（按位置）, named } */
export function readTemplate(inside) {
  const [name, ...args] = splitArgs(inside);
  const list = [];
  const named = {};
  for (const arg of args) {
    const found = KEY.exec(arg);
    if (!found) list.push(arg.trim());
    else if (/^\d+$/.test(found[1])) list[found[1] - 1] = found[2].trim();
    else named[found[1].toLowerCase()] = found[2].trim();
  }
  return { name: name.trim(), list: [...list].map((value) => value ?? ''), named };
}

/** 去掉 wiki 的记号，只留看得见的字 */
export function plain(text) {
  let out = text
    .replace(/<ref[\s\S]*?(?:<\/ref>|\/>)/gi, '')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]*>/g, '');
  for (let before; before !== out;) {
    before = out;
    out = out
      .replace(/\{\{([^{}]*)\}\}/g, (_, inside) => {
        const { name, list } = readTemplate(inside);
        if (/^co$/i.test(name)) return list.at(-1) ?? '';
        if (/^(?:icon|trigger|clear|anchor)$/i.test(name)) return '';
        return /^(?:=|!)$/.test(name) ? name : (list[0] ?? '');
      })
      .replace(/\[\[(?:file|image|category):(?:[^[\]]|\[[^[\]]*\])*\]\]/gi, '')
      .replace(/\[\[(?:[^[\]|]*\|)?([^[\]|]*)\]\]/g, '$1');
  }
  return out
    .replace(/\[https?:\S+\s+([^\]]*)\]/g, '$1')
    .replace(/'{2,}/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/[’‘`]/g, "'")
    .replace(/[\s_]+/g, ' ')
    .trim();
}

const NUMBER = '(\\d+)';
/** 数量：[最少, 最多]，最多是 null 表示没有上限；没写、写 ? 的返回 undefined */
export function readCount(text) {
  const clean = plain(text)
    .replace(/[–—]/g, '-')
    .replace(/^[~≈x]\s*|\s*(?:x|±|\?)$/gi, '')
    .trim();
  const range = new RegExp(`^${NUMBER}\\s*(?:-|~|/|to|or)\\s*${NUMBER}$`, 'i').exec(clean);
  if (range) return [Math.min(range[1], range[2]), Math.max(range[1], range[2])];
  const open = new RegExp(`^${NUMBER}\\s*(?:\\+|-|\\(?or more\\)?)$`, 'i').exec(clean);
  if (open) return [Number(open[1]), null];
  return /^\d+$/.test(clean) ? [Number(clean), Number(clean)] : undefined;
}

const ORDINALS = [
  'first',
  'second',
  'third',
  'fourth',
  'fifth',
  'sixth',
  'seventh',
  'eighth',
  'ninth',
  'tenth',
];
const NTH = `(\\d+)(?:st|nd|rd|th)|(${ORDINALS.join('|')})`;
const nth = (digits, word) => (digits ? Number(digits) : ORDINALS.indexOf(word.toLowerCase()) + 1);
/** “第三波”“Wave 3”“3rd wave”；`nouns` 是那个词的几种写法 */
function numbered(text, nouns) {
  const before = new RegExp(`\\b(?:${NTH})\\s+(?:${nouns})\\b`, 'i').exec(text);
  if (before) return { n: nth(before[1], before[2]), said: before[0] };
  const after = new RegExp(
    `\\b(?:${nouns})\\s*#?\\s*(\\d+)(?!\\d|\\s*(?:-|to)?\\s*\\d*\\s*(?:km|sec|min))`,
    'i',
  ).exec(text);
  return after ? { n: Number(after[1]), said: after[0] } : undefined;
}

const ROOM = 'room|pocket|location|area|stage|site|level|zone';
const WAVE = 'reinforcement wave|reinforcement spawn|reinforcements?|reinforcment|waves?|spawn';
const STRUCTURES =
  /^(?:\W|other|the|main|notable|important|lootable|destructible|hackable)*(?:structures?|objects?|asteroids?|containers?|loot|cans?|gates?|acceleration gates?|buildings?|ore|ores|gas clouds?|environment|items?|points? of interest)\b/i;
const FACTIONS = [
  [/\bangels?\b|\bcartel\b/i, 500011],
  [/\bblood\b/i, 500012],
  [/\bguristas?\b/i, 500010],
  [/\bsansha/i, 500019],
  [/\bserpentis\b/i, 500020],
  [/\brogue drones?\b|\bdrones?\b/i, 500025],
  [/\bmordu/i, 500018],
  [/\bcaldari\b/i, 500001],
  [/\bminmatar\b/i, 500002],
  [/\bamarr\b/i, 500003],
  [/\bgallente\b/i, 500004],
  [/\bthukker\b/i, 500015],
  [/\bequilibrium of mankind\b|\beom\b/i, 500027],
];
/** 文字里写了哪几个势力 */
export const factionsIn = (text) =>
  FACTIONS.filter(([pattern]) => pattern.test(text)).map(([, id]) => id);

/** 距离（米）：“30 km”“17-32 km”“~40km” */
export function readAway(text) {
  const clean = text.replace(/[–—]/g, '-').replace(/(\d),(\d{3})/g, '$1$2');
  const found =
    /(\d+(?:\.\d+)?)\s*(?:km)?\s*(?:-|to|~)\s*(\d+(?:\.\d+)?)\s*km\b|(\d+(?:\.\d+)?)\s*km\b/i.exec(
      clean,
    );
  if (!found) return undefined;
  const ends = found[3] ? [found[3], found[3]] : [found[1], found[2]];
  const [low, high] = ends.map((km) => Math.round(km * 1000)).sort((a, b) => a - b);
  return { away: [low, high], said: found[0] };
}

/** 一句标题里写了什么：第几间、第几波（0 是进场时已经在的）、多远、会不会马上开火…… */
export function readLabel(label) {
  const out = {};
  let rest = label;
  const drop = (said) => {
    rest = rest.replace(said, ' ');
  };
  const room = numbered(rest, ROOM);
  if (room) {
    out.room = room.n;
    drop(room.said);
  }
  const away = readAway(rest);
  if (away) {
    out.away = away.away;
    rest = rest.replace(/[–—]/g, '-').replace(/(\d),(\d{3})/g, '$1$2');
    drop(away.said);
  }
  const many =
    /\bwaves?\s*#?\s*(\d+)\s*(?:-|to|and|&)\s*(\d+)\b|\b(?:wave)\s*#?\s*(\d+)\s*\+/i.exec(rest);
  if (many) {
    out.wave = Number(many[1] ?? many[3]);
    out.until = many[2] ? Number(many[2]) : null;
    drop(many[0]);
  }
  const initial =
    /\b(?:initial(?:ly)?|already spawned|at warp[ -]?in|on (?:arrival|grid)|starting)\b(?:\s+(?:defend(?:ers?|ing fleet)|hostiles?|forces?|spawns?|groups?|waves?|enem(?:y|ies)|fleet|defen[cs]e))*/i.exec(
      rest,
    );
  const wave = many ? undefined : numbered(rest, WAVE);
  if (wave && (!initial || /already/i.test(initial[0]) || !/spawn|wave/i.test(initial[0]))) {
    out.wave = wave.n;
    drop(wave.said);
  } else if (initial && !many) {
    out.wave = 0;
    drop(initial[0]);
  }
  const group = numbered(rest, 'group') ?? /\bgroup\s+([A-Z])\b/.exec(rest);
  if (group) {
    out.group = group.n ?? group[1];
    drop(group.said ?? group[0]);
  }
  const auto =
    /\b(?:auto|instant|immediate)[- ]*(?:aggro|aggress\w*|attack)\w*|\baggro at warp-?in\b/i.exec(
      rest,
    );
  if (auto) {
    out.auto = true;
    drop(auto[0]);
  }
  const maybe =
    /\b(?:possibl[ey]|potential|rare|bonus|optional|chance|occasional\w*|random|sometimes|may spawn)\b/gi;
  if (maybe.test(rest)) {
    out.maybe = true;
    rest = rest.replace(maybe, ' ');
  }
  // 没有编号的“Reinforcements”：后来才到，不知道第几波
  if (
    out.wave === undefined &&
    /^\W*(?:timed )?(?:reinforcements?|reinforcement (?:waves?|spawns?|fleet))\W*$/i.test(rest)
  ) {
    out.later = true;
    rest = '';
  }
  if (STRUCTURES.test(label)) out.things = true;
  rest = rest
    .replace(
      /\b(?:from (?:the )?(?:warp[- ]?in|landing|gate|beacon)|away|off|at|distance|approx\w*)\b/gi,
      ' ',
    )
    .replace(/[\s,;:~@()[\]\-/.*]+/g, ' ')
    .trim();
  // 剩下的字说明别的事（在哪边、几分钟后来……），留原文
  if (
    /[a-z]{3}/i.test(rest) &&
    !/^(?:(?:hostile|defending|single|additional|npc|enemy|the|first|on|initial|inital)\s+)*(?:hostiles?|enem(?:y|ies)|groups?|rats|npcs?|defenders?|pirates|spawns?|waves?|forces?(?: on grid)?|fleet|pocket|room|grid|ships?|defen[cs]e)$/i.test(
      rest,
    )
  )
    out.said = label;
  return out;
}

const YES = /^(?:yes|y|true|x|\+)$/i;
/**
 * 打它会怎样：'wave:3'（刷第 3 波）、'wave'（刷下一波）、'escalation'、'objective'（任务目标）、
 * 'gate'（开门）、'end'（结束）；后面加 ':last'（打掉最后一只）、':attack'（打一下就触发）。归不进去的返回原文。
 */
export function readTrigger(text) {
  const clean = plain(text);
  if (!clean || /^(?:no|none|n\/a|\?)$/i.test(clean)) return undefined;
  const how = /\b(?:attack\w*|aggress\w*|aggro\w*|hit|shoot\w*|damag\w*|locking|targeting)\b/i.test(
    clean,
  )
    ? ':attack'
    : /\b(?:last|all|final|both|clear\w*)\b/i.test(clean)
      ? ':last'
      : '';
  if (YES.test(clean)) return 'wave';
  if (/\bnot\b|\bdoes ?n[o']t\b|\bno longer\b/i.test(clean)) return { said: clean };
  if (/escalat|expedition/i.test(clean) && !/\bend(?:s|ed|ing)?\b/i.test(clean))
    return 'escalation';
  if (/\bends?\b|\bdespawn/i.test(clean) && /expedition|site|escalation/i.test(clean)) return 'end';
  if (/\b(?:mission|objective)\b/i.test(clean)) return 'objective';
  if (/\bgates?\b/i.test(clean) && /unlock|open|activat/i.test(clean)) return 'gate';
  const wave = numbered(clean, WAVE);
  if (wave) return `wave:${wave.n}${how}`;
  if (
    /\b(?:next|another|more|new|additional|reinforcements?|following|subsequent)\b/i.test(clean) &&
    /\b(?:waves?|spawns?|reinforcements?|groups?)\b/i.test(clean)
  )
    return `wave${how}`;
  if (/^triggers?$/i.test(clean)) return 'wave';
  if (
    /^last\b.*\b(?:class|killed|destroyed|ship|one|kill)\b/i.test(clean) &&
    !/\btrigger/i.test(clean)
  )
    return 'wave:last';
  if (/escallation/i.test(clean)) return 'escalation';
  return { said: clean };
}

const MAYBE =
  /\b(?:may|might|maybe|can|could|possib\w*|potential\w*|chance|rare\w*|sometimes|occasional\w*|random|usually|often|probabl\w*|\?)/i;
const ALWAYS = /\b(?:always|guarant\w*|100 ?%|contains?|drops?|carr(?:y|ies))\b/i;
const TASK = /\b(?:key|passcard|pass ?key|mission|objective|quest|required)\b/i;
/** 掉落按句子分开，明确写必掉的 `sure`；写了可能、几率的不是 */
export function readDrops(text) {
  return plain(text)
    .split(/(?<=[a-z)%])[.;]\s+|\s*\*\s+/i)
    .map((said) => said.replace(/[.\s]+$/, '').trim())
    .filter((said) => said && !YES.test(said) && !/^(?:no|none|\?|nothing|n\/a)$/i.test(said))
    .map((said) => ({
      said,
      ...(ALWAYS.test(said) && !MAYBE.test(said) && { sure: true }),
      ...(TASK.test(said) && !/\b(?:not|unnecessary|isn't)\b/i.test(said) && { task: true }),
    }));
}

/** 船级：把写法统一；不是怪的返回 { thing } */
const SIZES = [
  ['supercarrier', /supercarrier/i],
  ['carrier', /carrier/i],
  ['dreadnought', /dreadnought/i],
  ['titan', /titan/i],
  ['battleship', /battleship/i],
  ['battlecruiser', /battlecruiser/i],
  ['cruiser', /cruiser|cruier/i],
  ['destroyer', /destroyer/i],
  ['frigate', /frigate/i],
  ['fighter', /fighter/i],
  ['drone', /drone/i],
  ['sentry', /sentr(?:y|ies)/i],
  ['industrial', /industrial|hauler|freighter|barge|shuttle/i],
];
export function readClass(text) {
  const clean = plain(text);
  const size = SIZES.find(([, pattern]) => pattern.test(clean))?.[0];
  const rank = /^(?:elite|commander|overseer|officer)/i.exec(clean)?.[0].toLowerCase();
  return {
    ...(size && { size }),
    ...(rank && { rank }),
    ...(/^(?:friendly|neutral)/i.test(clean) && { friend: true }),
    ...(!size && clean && !/^\?+$|^unknown$/i.test(clean) && { thing: clean }),
  };
}

const KNOWN = new Set(
  'note trigger point ewar ewar2 ewar3 cargo drop end destructible loot info extra'.split(' '),
);
const TYPOS = {
  piont: 'point',
  opint: 'point',
  noye: 'note',
  node: 'note',
  ewarp: 'ewar',
  ewawr: 'ewar',
  shinycargo: 'cargo',
  eawr: 'ewar',
};
const NPC_HEAD = /^(?:NPCTableHead|npcth)$/i;
const NPC_ROW = /^(?:NPCTableRow|npctr)$/i;
const NPC_PART = /^(?:NPCTableSeparator|npcts)$/i;

/** 沉睡者的表：模板里按缩写写了怪名 */
export function sleeperNames(template) {
  const names = new Map();
  const found =
    /^\s*\|([^=\n]*)=\s*(?:<!--.*?-->)?\s*<tr>([\s\S]*?)(?=^\s*\|[^=\n]*=\s*(?:<!--.*?-->)?\s*<tr>|(?![\s\S]))/gm;
  for (const [, keys, body] of template.matchAll(found)) {
    const name = /\{\{#if: \{\{\{2\|\}\}\} \| \{\{\{2\}\}\} \}\}\s*([^{]+?)\s*\{\{#if/.exec(
      body,
    )?.[1];
    if (name) for (const key of keys.split('|')) names.set(key.trim().toLowerCase(), plain(name));
  }
  return names;
}

/**
 * 整页 → { groups, problems }。
 * 组：{ path（各级标题）, caption, part, rows, order }；行：{ class, count, names（原文）, note, trigger, drops, point, ewar }。
 */
export function readPage(text, sleepers = new Map()) {
  const page = text
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<nowiki>[\s\S]*?<\/nowiki>/gi, '')
    .replace(/<\/?(?:noinclude|includeonly|onlyinclude)>/gi, '');
  const problems = [];
  const groups = [];
  const path = [];
  let table;
  let group;
  const open = (part) => {
    group = { path: path.map(({ title }) => title), caption: table.caption, part, rows: [] };
    groups.push(group);
  };
  const add = (row) => {
    if (!table) table = { caption: '' };
    if (!group) open('');
    group.rows.push(row);
  };
  for (let i = 0; i < page.length;) {
    const lineStart = !i || page[i - 1] === '\n';
    if (lineStart && page[i] === '=') {
      const line = page.slice(i, page.indexOf('\n', i) < 0 ? undefined : page.indexOf('\n', i));
      const found = /^(={1,6})\s*(.*?)\s*\1\s*$/.exec(line);
      if (found) {
        while (path.length && path.at(-1).level >= found[1].length) path.pop();
        path.push({ level: found[1].length, title: plain(found[2]) });
        table = undefined;
        group = undefined;
        i += line.length;
        continue;
      }
    }
    if (page.startsWith('|}', i) && page[i + 2] !== '}') {
      table = undefined;
      group = undefined;
      i += 2;
      continue;
    }
    if (!page.startsWith('{{', i)) {
      i += 1;
      continue;
    }
    const end = endOf(page, i);
    const name = /^\{\{\s*([^|{}\n]*)/.exec(page.slice(i, i + 80))?.[1].trim() ?? '';
    const ours =
      NPC_HEAD.test(name) || NPC_ROW.test(name) || NPC_PART.test(name) || /^npcwh$/i.test(name);
    if (!ours) {
      // 别的模板里面也可能包着怪表，往里看
      i += 2;
      continue;
    }
    if (end < 0) {
      problems.push(['unclosed', page.slice(i, i + 80)]);
      i += 2;
      continue;
    }
    const { list, named } = readTemplate(page.slice(i + 2, end - 2));
    i = end;
    if (NPC_HEAD.test(name)) {
      table = { caption: plain(list[0] ?? '') };
      group = undefined;
    } else if (NPC_PART.test(name)) {
      table ??= { caption: '' };
      open(plain(list[0] ?? ''));
    } else if (NPC_ROW.test(name)) {
      add(readRow(list, named, problems));
      if (named.end) {
        table = undefined;
        group = undefined;
      }
    } else {
      const [key = '', count = '', extra = ''] = list;
      if (/^start2?$/i.test(key)) table = { caption: '' };
      else if (/^end$/i.test(key)) table = undefined;
      else if (/^wave$/i.test(key)) {
        table ??= { caption: '' };
        open(plain(count));
        continue;
      } else {
        const known = sleepers.get(key.toLowerCase());
        if (!known) problems.push(['sleeper', key]);
        add({
          name: known ?? key,
          count: readCount(count),
          drops: [],
          ...(/\{\{\s*trigger/i.test(extra + count) && { trigger: 'wave' }),
        });
        continue;
      }
      group = undefined;
    }
  }
  return { groups: groups.filter(({ rows }) => rows.length), problems };
}

function readRow(list, given, problems) {
  const named = {};
  for (const [key, value] of Object.entries(given)) {
    const known = TYPOS[key] ?? key;
    if (!KNOWN.has(known) && value) problems.push(['parameter', `${key}=${value}`]);
    named[known] = value;
  }
  const [kind = '', count = '', name = '', ...more] = list;
  const amount = readCount(count);
  if (!amount && count.trim() && !/^\?+$/.test(count.trim()))
    problems.push(['count', count.trim()]);
  for (const extra of more) {
    if (extra && !/^\.*$/.test(extra) && !/^trigger$/i.test(extra)) problems.push(['extra', extra]);
  }
  const trigger =
    readTrigger(named.trigger ?? '') ??
    (more.some((extra) => /^trigger$/i.test(extra)) ? 'wave' : undefined);
  if (trigger?.said) problems.push(['trigger', trigger.said]);
  const note = plain(named.note ?? '');
  return {
    ...readClass(kind),
    name: plain(name),
    ...(amount && { count: amount }),
    ...(trigger && { trigger }),
    ...(note && { note }),
    drops: [
      ...readDrops(named.cargo ?? ''),
      ...readDrops(named.drop ?? ''),
      ...readDrops(named.loot ?? ''),
    ],
    ...(named.point &&
      !/^no\b/i.test(named.point) && { point: /scram/i.test(named.point) ? 'scram' : 'point' }),
  };
}
