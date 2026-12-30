import { describe, expect, it } from 'vitest';
import { markupLength, parseEveText, serializeEveText } from '@/shared/eve-text/format';
import { markupFor, useSpec } from '@/shared/eve-text/uses';
import { buildTemplate, templateIds, templateUse } from '../templates';

type Messages = { textEditor: { template: Record<string, Record<string, string>> } };
const locales = import.meta.glob<Messages>('../../i18n/*.json', { eager: true, import: 'default' });
const measure = (text: string) => text.length * 7;

describe.each(Object.entries(locales))('%s 的模板', (_, messages) => {
  it.each(templateIds)('%s：文案齐全、不超限、写出再读入不变', (id) => {
    const words = messages.textEditor.template[id]!;
    const text = buildTemplate(
      id,
      (key) => {
        if (!words[key]) throw new Error(`缺文案 ${id}.${key}`);
        return words[key];
      },
      measure,
    );
    const shown = text.lines.flatMap(({ runs }) => runs.map((run) => run.text)).join('');
    expect(shown).not.toMatch(/\*\*|::/);
    const markup = markupFor(text, templateUse[id]);
    expect(markupLength(markup)).toBeLessThanOrEqual(useSpec(templateUse[id]).limit);
    expect(serializeEveText(parseEveText(markup).text)).toBe(markup);
  });
});
