/**
 * 掉落的文字里提到了什么：单件物品、蓝图，和两类没有逐件写的——死亡空间装备（“Pithum A-Type”）、
 * 势力装备（“Dread Guristas Cruiser Modules”）。说不清的（T1 ammo、meta modules、无人机和帝国的势力装备）留着原文，不猜。
 */
const MODULE = 7;
const BLUEPRINT = 9;
/** 旗舰级和建筑级的装备从这么大起，势力副本里不掉 */
const CAPITAL_VOLUME = 3000;

export const fold = (text) =>
  text
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

const FAMILIES =
  'Gist Gistii Gistum Pith Pithi Pithum Corpus Corpii Corpum Core Coreli Corelum Centus Centii Centum'.split(
    ' ',
  );

/** 势力装备：文案里的键、英文名开头、文字里的写法、副本的势力编号 */
const FACTIONS = [
  { key: 'dreadGuristas', name: 'Dread Guristas', said: 'dread(?: guristas?)?', id: 500010 },
  { key: 'domination', name: 'Domination', said: 'domination', id: 500011 },
  { key: 'darkBlood', name: 'Dark Blood', said: 'dark blood', id: 500012 },
  { key: 'trueSansha', name: 'True Sansha', said: 'true sansha', id: 500019 },
  { key: 'shadowSerpentis', name: 'Shadow Serpentis', said: 'shadow serpentis', id: 500020 },
];
const FACTION = FACTIONS.map(({ said }) => said).join('|');
/** 船级 → 装备的尺寸 */
const SIZES = { frigate: 'small', cruiser: 'medium', battleship: 'large' };
const SIZE = Object.keys(SIZES).join('|');
const FAMILY = new RegExp(`\\b(${FAMILIES.join('|')}) (?:(?:${SIZE}) )?([abcx]) type\\b`, 'gi');
const GOODS = 'modules?|mods?|loot|items?';
/** 势力名和“modules”中间可以隔着的词。“meta modules”不是势力装备，只认“Domination or meta modules”这种并列 */
const BETWEEN = `(?:(?:and |or )+meta )?(?:(?:faction|facyion|ammo|ammunition|charges|tags?|implants?|or|and|deadspace|${SIZE}|${FAMILIES.join('|').toLowerCase()}|[abcx] type) )*`;
const NAMED = new RegExp(`\\b(?:${FACTION}) ${BETWEEN}(?:${GOODS})\\b`);
/** 没写是哪个势力的。前面写着无人机、海军、某一件或者死亡空间等级的，说的是别的东西 */
const UNNAMED = new RegExp(
  `(?<!\\b(?:drone|sentient|navy|fleet|adaptive|type|type blood raider) )\\bfaction ${BETWEEN}(?:${GOODS})\\b`,
);
const EMPIRE = /\b(?:navy|republic fleet|khanid)\b/;

const MARKET_SIZES = { small: 'small', medium: 'medium', large: 'large', heavy: 'large' };
const LAUNCHERS = [
  [/\brapid heavy\b|\bcruise\b|\btorpedo\b/, 'large'],
  [/\brapid light\b|\bheavy\b/, 'medium'],
  [/\brocket\b|\blight\b/, 'small'],
];
const THRUST = { 1: 'small', 5: 'small', 10: 'medium', 50: 'medium', 100: 'large', 500: 'large' };
/** 市场分组最后一级写着尺寸；没有写的看名字。不分尺寸、微型、特大的没有 */
export function moduleSize(name, market) {
  const words = fold(name);
  if (/\blauncher\b/.test(words)) return LAUNCHERS.find(([said]) => said.test(words))?.[1];
  const thrust = /\b(\d+)mn\b/.exec(words)?.[1];
  if (thrust) return THRUST[thrust];
  return MARKET_SIZES[fold(market ?? '')];
}

/**
 * `types`：types-search.json 的行；`categoryOf(物品组)`；`marketName(市场分组)` 是英文名。
 * 返回 `read(文字, 副本的势力)` → { types, kinds }，`kinds` 是 `table` 里的序号。
 */
export function createDrops({ types, categoryOf, marketName }) {
  const byName = new Map();
  const blueprints = new Map();
  const modules = [];
  for (const [id, name, , group, market, , volume] of types) {
    if (market) byName.set(fold(name), id);
    const category = categoryOf(group);
    if (category === BLUEPRINT) blueprints.set(fold(name), id);
    else if (category === MODULE)
      modules.push({ id, name, volume, size: moduleSize(name, marketName(market)) });
  }
  const table = [];
  const known = new Map();
  /** 登记一类；一件都没有的不算 */
  const kind = (key, about, keep) => {
    if (!known.has(key)) {
      const ids = modules.filter(keep).map(({ id }) => id);
      known.set(key, ids.length ? table.push({ ...about, types: ids }) - 1 : undefined);
    }
    return known.get(key);
  };
  const family = (name, tier) => {
    const said = `${FAMILIES.find((one) => one.toLowerCase() === name)} ${tier.toUpperCase()}-Type`;
    return kind(said, { name: said }, (module) => module.name.startsWith(`${said} `));
  };
  const equipment = ({ key, name }, size) =>
    kind(
      `${key} ${size ?? ''}`,
      { faction: key, ...(size && { size }) },
      (module) =>
        module.name.startsWith(`${name} `) &&
        module.volume < CAPITAL_VOLUME &&
        (!size || module.size === size),
    );

  /** 完整的物品名 → [开始, 结束, 编号]，先长后短 */
  const items = (words) => {
    const found = [];
    for (let i = 0; i < words.length; i += 1) {
      const tier = /^(\d+)(?:st|nd|rd|th)$/.exec(words[i]);
      if (tier && words[i + 1] === 'tier' && /^overseer/.test(words[i + 2] ?? '')) {
        const id = byName.get(`${words[i]} tier overseers personal effects`);
        if (id) found.push([i, i + 3, id]);
        continue;
      }
      for (let size = Math.min(8, words.length - i); size > 1; size -= 1) {
        const id = byName.get(words.slice(i, i + size).join(' '));
        if (!id) continue;
        found.push([i, i + size, id]);
        i += size - 1;
        break;
      }
    }
    return found;
  };
  /** “Gila BPC”“Vigilant/Vindicator BPC”：往前取 1 到 5 个词，并列的接着往前。`at` 是 BPC 那个词 */
  const copiesAt = (words, at) => {
    const found = [];
    for (let end = at; ;) {
      const named = (size) => blueprints.get(`${words.slice(end - size, end).join(' ')} blueprint`);
      let size = Math.min(5, end);
      while (size && !named(size)) size -= 1;
      if (!size) return found;
      found.unshift(named(size));
      end -= size;
      if (words[end - 1] === 'or') end -= 1;
    }
  };
  /** 名字后面写着 BPC 的是蓝图，不是那件东西；“…Blueprint Data Vault”本身是物品 */
  const single = (words) => {
    const whole = items(words);
    const copies = words.flatMap((word, at) =>
      /^(?:bpcs?|blueprints?)$/.test(word) && !whole.some(([from, to]) => from <= at && at < to)
        ? [{ at, ids: copiesAt(words, at) }]
        : [],
    );
    return [
      ...whole
        .filter(([, to]) => !copies.some(({ at, ids }) => at === to && ids.length))
        .map(([, , id]) => id),
      ...copies.flatMap(({ ids }) => ids),
    ];
  };

  return {
    table,
    read(said, factionID) {
      const text = fold(said);
      const words = text.split(' ');
      const own = [...text.matchAll(FAMILY)].map(([, name, tier]) =>
        family(name.toLowerCase(), tier),
      );
      const named = FACTIONS.filter((one) => new RegExp(`\\b${one.said}\\b`).test(text));
      const meant =
        NAMED.test(text) || (UNNAMED.test(text) && !EMPIRE.test(text))
          ? named.length
            ? named
            : FACTIONS.filter(({ id }) => id === factionID)
          : [];
      // 几类并列时船级管整句
      const size = SIZES[new RegExp(`\\b(${SIZE})\\b`).exec(text)?.[1]];
      // “Domination Frigate C-Type Modules”没写是哪一族的死亡空间装备，不当成势力装备
      const vague = new RegExp(`\\b(?:${FACTION}) (?:(?:${SIZE}) )?[abcx] type\\b`).test(text);
      const gear = vague ? [] : meant.map((one) => equipment(one, size));
      return {
        types: [...new Set(single(words))],
        kinds: [...new Set([...own, ...gear])].filter((n) => n !== undefined),
      };
    },
  };
}
