/** 把 wiki 写的怪名对上 SDE 的物品。“A/B/C”是几种之一；对不上的留下原文，不猜。 */

const fold = (text) =>
  text
    .toLowerCase()
    .replace(/[’‘`]/g, "'")
    .replace(/[^a-z0-9♦]+/g, ' ')
    .trim();

/** SDE 的物品组名 → 船级；先长后短 */
const SIZES = [
  'supercarrier',
  'carrier',
  'dreadnought',
  'titan',
  'battleship',
  'battlecruiser',
  'cruiser',
  'destroyer',
  'frigate',
  'fighter',
  'drone',
];
const SENTRY = /sentry gun|overseer's sentry/i;
const HAULER = /hauler|transport|industrial|freighter|shuttle/i;
export function sizeOf(group) {
  const name = group
    .toLowerCase()
    .replace('battle cruiser', 'battlecruiser')
    .replace('rogue drone ', '');
  if (SENTRY.test(name)) return 'sentry';
  return (
    SIZES.find((size) => name.includes(size)) ?? (HAULER.test(name) ? 'industrial' : undefined)
  );
}

/**
 * `types`：[typeID, 英文名, 物品组的英文名]，只有实体（分类 11）。
 * 返回 find(name, { size, factions })：→ [typeID…]；同名的先按船级、再按势力挑，挑不出就都留着。
 */
export function createNames(types) {
  const byName = new Map();
  for (const [id, name, group] of types) {
    const key = fold(name);
    if (!key) continue;
    if (!byName.has(key)) byName.set(key, []);
    byName.get(key).push({ id, name, group, size: sizeOf(group) });
  }
  const narrow = (list, keep) => {
    const kept = list.filter(keep);
    return kept.length ? kept : list;
  };
  const exact = (name) => {
    const key = fold(name);
    return (
      byName.get(key) ??
      // 复数和单数写法混用
      byName.get(key.replace(/ies$/, 'y')) ??
      byName.get(key.replace(/s$/, '')) ??
      byName.get(key.replace(/^the /, ''))
    );
  };
  function find(name, { size, factions = [] } = {}) {
    const found = exact(name);
    if (!found) return undefined;
    let list = found;
    if (list.length > 1 && size) list = narrow(list, (type) => type.size === size);
    if (list.length > 1 && factions.length)
      list = narrow(list, ({ group }) => factions.some((word) => group.includes(word)));
    // 同样的名字，小行星带的和副本的都有时是副本的
    if (list.length > 1)
      list = narrow(list, ({ group }) => !/^(?:Asteroid|Irregular|♦)/.test(group));
    return list.map(({ id }) => id).sort((a, b) => a - b);
  }
  /** 只差一两个字母的错字（“Corelli”“Scavanger”）：要唯一、船级一致；字母太短的词和数字不能差 */
  const spelled = new Map();
  for (const [key, list] of byName) {
    const shape = key
      .split(' ')
      .map((word) => word[0])
      .join('');
    if (!spelled.has(shape)) spelled.set(shape, []);
    spelled.get(shape).push([key.split(' '), list]);
  }
  function near(name, context = {}) {
    const words = fold(name).split(' ');
    const close = (spelled.get(words.map((word) => word[0]).join('')) ?? []).filter(
      ([other, list]) =>
        other.every(
          (word, i) =>
            word === words[i] ||
            (Math.min(word.length, words[i].length) >= 5 && typo(word, words[i])),
        ) &&
        (!context.size || list.some(({ size }) => size === context.size)),
    );
    return close.length === 1 ? find(close[0][1][0].name, context) : undefined;
  }
  return { find, near };
}

/** 差一个字母，或者相邻两个换了位置 */
function typo(a, b) {
  if (/\d/.test(a + b) || Math.abs(a.length - b.length) > 1) return false;
  let from = 0;
  while (from < a.length && a[from] === b[from]) from += 1;
  let end = 0;
  while (end < Math.min(a.length, b.length) - from && a.at(-1 - end) === b.at(-1 - end)) end += 1;
  const [x, y] = [a, b].map((word) => word.slice(from, word.length - end));
  return x.length + y.length <= 2 || (x.length === 2 && x === [...y].reverse().join(''));
}

const MORE = /^(?:\.{2,}|…|etc\.?|others?|and more|and others)$/i;
/** “A/B, C or D…” → 各段；`more` 表示后面还有没写出来的 */
export function splitNames(text) {
  let more = false;
  const parts = text
    .replace(/\s*(?:\.{2,}|…)\s*/g, (all) => {
      more = true;
      return all.trim() && '/';
    })
    .split(/\s*(?:\/|,|;|\bor\b|\band\b|&|\|)\s*/i)
    .map((part) => part.trim())
    .filter((part) => {
      if (MORE.test(part)) more = true;
      return part && !MORE.test(part);
    });
  return { parts, more };
}

/** 一段名字的几种完整写法：前面借第一个完整名字的开头，后面借最后一段的结尾（“Core Rear/High Admiral”） */
function* fuller(part, others) {
  yield part;
  for (const other of others) {
    const words = other.split(' ');
    for (let keep = Math.max(1, words.length - 1); keep > 0; keep -= 1)
      yield `${words.slice(0, keep).join(' ')} ${part}`;
  }
  for (const other of others) {
    const words = other.split(' ');
    for (let from = Math.min(1, words.length - 1); from < words.length; from += 1)
      yield `${part} ${words.slice(from).join(' ')}`;
  }
}

/** 一行的名字 → { kinds: [[typeID…]…], more, missed: [对不上的名字…] } */
export function resolveNames(text, names, context) {
  const whole = text.trim();
  const direct = whole && names.find(whole, context);
  if (direct) return { kinds: [direct], more: false, missed: [] };
  // “Sentry Gun (Tower Sentry Bloodraider I)”：括号里写的常是真名
  const inner = /\(([^()]{4,})\)/.exec(whole);
  if (inner) {
    const found = names.find(inner[1], context);
    if (found) return { kinds: [found], more: false, missed: [] };
  }
  const bare = whole.replace(/\s*\([^()]*\)\s*/g, ' ').trim();
  const { parts, more } = splitNames(bare);
  const known = [];
  const kinds = new Map();
  const missed = [];
  const pending = [];
  const take = (name, found) => {
    known.push(name);
    kinds.set(found.join(), found);
  };
  for (const part of parts) {
    const found = names.find(part, context);
    if (found && part.includes(' ')) take(part, found);
    else pending.push(part);
  }
  for (const part of pending) {
    const others = [...known, ...parts.filter((other) => other !== part)];
    const tries = [...fuller(part, others)];
    const right = tries.find((name) => names.find(name, context));
    const close = right ?? tries.find((name) => name.includes(' ') && names.near(name, context));
    if (close) take(close, names.find(close, context) ?? names.near(close, context));
    else missed.push(part);
  }
  return { kinds: [...kinds.values()], more, missed };
}
