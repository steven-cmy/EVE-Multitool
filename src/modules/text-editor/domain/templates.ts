import { DEFAULT_FONT, type EveText, type Line, type Style } from '@/shared/eve-text/format';
import { MOTD_PINK, type UseId } from '@/shared/eve-text/uses';
import { alignColumns, type Measure } from '@/shared/eve-text/shape';

/**
 * 模板：文字来自文案，这里只管排版。套用后就是普通内容。
 * 文案里 `**这样**` 的部分用强调格式；`::` 分列，套用时用真实字宽对齐。
 */
export const templateIds = [
  'traits',
  'recruitment',
  'record',
  'motd',
  'structure',
  'fleet',
] as const;
export type TemplateId = (typeof templateIds)[number];

export const templateUse: Record<TemplateId, UseId> = {
  traits: 'bio',
  recruitment: 'corporation',
  record: 'bio',
  motd: 'channelMotd',
  structure: 'structure',
  fleet: 'fleetMotd',
};

const BODY = DEFAULT_FONT.color;
const WHITE = '#ffffffff';
const BLUE = '#ff4c8cb0';
const VALUE = '#ffc3e9ff';
const NOTE = '#ff808080';
const SOFT = '#ff999999';

const rich = (text: string, base: Style, strong: Style): Line => ({
  runs: text
    .split('**')
    .map((part, index) => ({
      size: 15,
      ...(index % 2 ? { ...base, ...strong } : base),
      text: part,
    }))
    .filter((run) => run.text),
});
const plain = (text: string, style: Style = { color: BODY }) => rich(text, style, { bold: true });
const title = (text: string, color = WHITE) => plain(text, { size: 24, color, bold: true });
const heading = (text: string) => plain(text, { color: BLUE, bold: true });
const gap = (): Line => ({ runs: [], end: { size: 15, color: BODY } });

/** 几行 `数值::说明`：分别上色，再按字宽对齐 */
const table = (
  text: string,
  measure: Measure,
  look: { value: Style; note: Style; rightFirst?: boolean },
): Line[] => {
  const rows = text.split('\n').map((row): Line => {
    const [value = '', ...notes] = row.split('::');
    const runs = [...rich(value, look.value, {}).runs];
    for (const note of notes) {
      runs.push({ size: 15, color: look.note.color, text: '  ' });
      runs.push(...rich(note, look.note, { color: BODY, bold: true }).runs);
    }
    return { runs };
  });
  return alignColumns(rows, measure, look.rightFirst);
};

export function buildTemplate(
  id: TemplateId,
  /** 取 `textEditor.template.<id>.<key>` */
  t: (key: string) => string,
  measure: Measure,
): EveText {
  const lines = (text: string, style?: Style) => text.split('\n').map((line) => plain(line, style));
  const facts = (key: string) =>
    table(t(key), measure, { value: { color: BLUE, bold: true }, note: { color: BODY } });
  const traits = (key: string) =>
    table(t(key), measure, {
      value: { color: VALUE, bold: true },
      note: { color: NOTE },
      rightFirst: true,
    });

  const build: Record<TemplateId, () => Line[]> = {
    traits: () => [
      plain(t('quote'), { size: 24, color: BODY }),
      plain(`    ${t('author')}`, { size: 12, color: SOFT }),
      gap(),
      ...lines(t('about'), { color: SOFT }),
      gap(),
      heading(t('skillTitle')),
      ...traits('skillRows'),
      heading(t('roleTitle')),
      ...traits('roleRows'),
    ],
    recruitment: () => [
      title(t('name')),
      ...lines(t('about')),
      gap(),
      heading(t('offerTitle')),
      ...lines(t('offers')),
      gap(),
      heading(t('needTitle')),
      ...lines(t('needs')),
      gap(),
      heading(t('contactTitle')),
      ...facts('contacts'),
    ],
    record: () => [
      title(t('name')),
      gap(),
      ...table(t('rows'), measure, {
        value: { color: VALUE, bold: true },
        note: { color: SOFT },
        rightFirst: true,
      }),
      gap(),
      heading(t('bestTitle')),
      ...facts('best'),
    ],
    motd: () => [
      title(t('name')),
      ...lines(t('about')),
      gap(),
      ...facts('facts'),
      gap(),
      plain(t('warning'), { color: MOTD_PINK }),
    ],
    structure: () => [
      title(t('name')),
      ...lines(t('about')),
      gap(),
      ...facts('facts'),
      gap(),
      plain(t('contact'), { size: 12, color: SOFT }),
    ],
    fleet: () => [
      title(t('name'), '#ffffff00'),
      ...facts('facts'),
      gap(),
      heading(t('rulesTitle')),
      ...lines(t('rules')),
    ],
  };
  return { lines: build[id](), base: DEFAULT_FONT };
}
