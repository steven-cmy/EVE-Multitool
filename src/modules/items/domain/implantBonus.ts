/**
 * 植入体和增效剂的加成写在描述正文里（SDE 没有 typeBonus）。这里只给原文上色，不改字：
 * 效果名和舰船加成的小标题同色，数值同数值色，效果内容同说明色。
 * 写法是按 SDE 里全部植入体的 8 种语言描述归纳的。
 */
import { TRAIT_COLORS } from '@/shared/eve-text/palette';

/** 效果名；长的写在前面 */
const EFFECT_LABELS = [
  // zh
  '植入体套装效果',
  '主要效果',
  '次要效果',
  '三级效果',
  '套件效果',
  '套装效果',
  '加成',
  // en
  'Implant Set Effect',
  'Primary Effect',
  'Secondary Effects?',
  'Tertiary Effect',
  'Set Effect',
  'Bonus(?:es)?',
  'Effect',
  'Penalty',
  // de
  'Implantatset-Effekt',
  'Primärer Effekt',
  'Sekundärer Effekt',
  'Tertiärer Effekt',
  'Set-Effekt',
  'Boni',
  'Effekt',
  // es
  'Efecto de conjunto del implante',
  'Efecto de conjunto',
  'Efecto principal',
  'Efectos? secundarios?',
  'Efecto terciario',
  'Bonificaci(?:ón|ones)',
  'Efecto',
  // fr
  'Effet principal',
  'Effet secondaire',
  'Effet supplémentaire',
  'Effet défini',
  'Effet d[eu] set',
  // ja
  'インプラントセット効果',
  'セット効果',
  '第[123１２３]効果',
  'ボーナス',
  '効果',
  // ko
  '임플란트 세트 효과',
  '세트 효과',
  '보조 효과',
  '주 효과',
  '효과',
  '보너스',
  '패널티',
  // ru
  'Эффект от вживления имплантата',
  'Синергетический эффект',
  'Дополнительный эффект',
  'Основной эффект',
  'Бонусы?',
  'Эффект',
];

/** 到这里效果内容结束：时限和附注不是加成 */
const OTHER_LABELS = [
  '注',
  '基础持续时间',
  'Note',
  'Base [Dd]uration',
  'Duration',
  'Expiry date',
  'Grunddauer',
  'Dauer',
  'Ablaufdatum',
  'Duración',
  'Durée',
  '基本持続時間',
  '有効期限',
  '참고',
  '지속 ?시간',
  '만료일',
  'Примечание',
  'Базовая длительность',
  'Длительность',
  'Срок годности',
];

const LABEL = new RegExp(
  `(?:(${EFFECT_LABELS.join('|')})|(?:${OTHER_LABELS.join('|')}))\\s*[:：]`,
  'g',
);

/** 前面紧挨字母、数字或连字符的是型号（CA-1、D5-10T），“第2”是序数 */
const HEAD = '(?<![A-Za-z0-9.,\\-第])';
const NUMBER = '\\d+(?:[.,]\\d+)?';
const PERCENT = '[ \\u00a0\\u202f]?[%％]';
/** “+ 3”中间的空格也认；减号不认，免得把列表的短横当符号 */
const SIGN = '(?:\\+[ \\u00a0]?|[\\-−])';
/** 属性植入体在有些语言里只写“增加 3 点” */
const POINTS = '(?= ?(?:ポイント|единиц|点))';
/** 百分数、带正负号的数和属性点数：出现在哪里都算加成 */
const VALUE = new RegExp(
  `${HEAD}(?:${SIGN}?${NUMBER}${PERCENT}|${SIGN}${NUMBER}|${NUMBER}${POINTS})`,
  'g',
);
/** 效果内容里的数都算（中文写“增加4”） */
const BARE = new RegExp(`${HEAD}${SIGN}?${NUMBER}(?:${PERCENT}|(?![A-Za-z0-9]))`, 'g');

const enum Mark {
  Plain,
  Note,
  Label,
  Value,
}

const WRAP: Record<Mark, [string, string]> = {
  [Mark.Plain]: ['', ''],
  [Mark.Note]: [`<color=${TRAIT_COLORS.note}>`, '</color>'],
  [Mark.Label]: [`<color=${TRAIT_COLORS.heading}><b>`, '</b></color>'],
  [Mark.Value]: [`<color=${TRAIT_COLORS.value}><b>`, '</b></color>'],
};

/** 按整段文字逐字标记，标签不算字，`<br>` 算换行 */
const markText = (text: string): Mark[] => {
  const marks = new Array<Mark>(text.length).fill(Mark.Plain);
  let offset = 0;
  for (const line of text.split('\n')) {
    const set = (from: number, length: number, mark: Mark) =>
      marks.fill(mark, offset + from, offset + from + length);
    const values = (part: string, from: number, pattern: RegExp) => {
      for (const found of part.matchAll(pattern)) {
        set(from + found.index, found[0].length, Mark.Value);
      }
    };
    const labels = [...line.matchAll(LABEL)];
    if (!labels.some((label) => label[1]) && line.match(VALUE)) {
      set(0, line.length, Mark.Note);
    }
    values(line, 0, VALUE);
    labels.forEach((label, index) => {
      if (!label[1]) {
        return;
      }
      const start = label.index + label[0].length;
      const end = labels[index + 1]?.index ?? line.length;
      set(label.index, label[0].length, Mark.Label);
      set(start, end - start, Mark.Note);
      values(line.slice(start, end), start, BARE);
    });
    offset += line.length + 1;
  }
  return marks;
};

export const highlightImplant = (markup: string): string => {
  // 奇数位是标签
  const parts = markup.split(/(<\/?[A-Za-z][^>]*>)/);
  const isBreak = (tag: string) => /^<br\b/i.test(tag);
  const marks = markText(
    parts.map((part, index) => (index % 2 ? (isBreak(part) ? '\n' : '') : part)).join(''),
  );

  let offset = 0;
  return parts
    .map((part, index) => {
      if (index % 2) {
        offset += isBreak(part) ? 1 : 0;
        return part;
      }
      let result = '';
      for (let from = 0, to = 1; from < part.length; from = to++) {
        const mark = marks[offset + from]!;
        while (to < part.length && marks[offset + to] === mark) to++;
        const [open, close] = WRAP[mark];
        result += open + part.slice(from, to) + close;
      }
      offset += part.length;
      return result;
    })
    .join('');
};
