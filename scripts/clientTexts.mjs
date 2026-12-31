/**
 * 客户端里的文字：按编号从 localization_fsd_<语言>.pickle 取，SDE 里没有的才来这里找。每种语言一个文件，40 到 90 MB。
 */
/** 文件名里的语言 → 我们用的 */
const LANGUAGES = {
  'en-us': 'en',
  de: 'de',
  es: 'es',
  fr: 'fr',
  ja: 'ja',
  ko: 'ko',
  ru: 'ru',
  zh: 'zh',
};

/** 编号 → { en, zh… }；缺哪种语言的哪条就没有。文件很大，一个读完再读下一个 */
export async function readLocalized(client, wanted) {
  const out = new Map([...wanted].map((id) => [id, {}]));
  for (const [file, lang] of Object.entries(LANGUAGES)) {
    const data = await client.read(`res:/localizationfsd/localization_fsd_${file}.pickle`);
    const texts = readTexts(data, wanted);
    if (wanted.size && !texts.size) throw new Error(`no texts found for ${file}`);
    for (const [id, text] of texts) if (text) out.get(id)[lang] = text;
  }
  return out;
}

/**
 * Python pickle 协议 0，内容是 (语言, { 编号: (文字, …) })。
 * 只认这份文件用到的指令，遇到别的抛错，不会执行任何东西。只留 `wanted` 里的编号。
 */
export function readTexts(data, wanted) {
  const texts = new Map();
  const memo = new Map();
  const marks = [];
  let stack = [];
  let main;
  let at = 0;
  const line = () => {
    const end = data.indexOf(10, at);
    if (end < 0) throw new Error('pickle ends in the middle of a line');
    const text = data.latin1Slice(at, end);
    at = end + 1;
    return text;
  };
  const cut = () => {
    const items = stack;
    stack = marks.pop();
    return items;
  };
  for (;;) {
    const code = String.fromCharCode(data[at]);
    at += 1;
    if (code === 'N') stack.push(undefined);
    else if (code === 'p') memo.set(line(), stack.at(-1));
    else if (code === 'g') stack.push(memo.get(line()));
    else if (code === 'I') stack.push(Number(line()));
    else if (code === 'V' || code === 'S') stack.push({ code, raw: line() });
    else if (code === '(') {
      marks.push(stack);
      stack = [];
    } else if (code === 't' || code === 'l') {
      const items = cut();
      stack.push(items);
    } else if (code === 'd') {
      cut();
      main ??= {};
      // 第一个字典是要的那张表，后面的是文字里变量的说明
      stack.push(marks.length === 1 && stack.length === 1 ? main : {});
    } else if (code === 'a') stack.pop();
    else if (code === 's') {
      const value = stack.pop();
      const key = stack.pop();
      if (stack.at(-1) === main && wanted.has(key)) texts.set(key, decode(value?.[0]));
    } else if (code === '.') return texts;
    else throw new Error(`unexpected pickle opcode ${JSON.stringify(code)} at ${at - 1}`);
  }
}

const ESCAPE = /\\(?:u([\da-fA-F]{4})|U([\da-fA-F]{8})|x([\da-fA-F]{2})|(n|r|t|'|"|\\))/g;
/** V 是只转义了 \u、\U 的文字；S 是 Python 的字符串写法，里面是 UTF-8 字节 */
function decode(value) {
  if (!value?.raw) return '';
  const text = value.code === 'S' ? value.raw.slice(1, -1) : value.raw;
  const plain = text.replace(ESCAPE, (all, u, U, x, c) => {
    if (u || U) return String.fromCodePoint(parseInt(u ?? U, 16));
    if (value.code === 'V') return all;
    return x ? String.fromCharCode(parseInt(x, 16)) : ({ n: '\n', r: '\r', t: '\t' }[c] ?? c);
  });
  return value.code === 'S' ? Buffer.from(plain, 'latin1').toString('utf8') : plain;
}
