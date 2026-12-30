// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_FONT, type EveText } from '@/shared/eve-text/format';
import {
  deleteDraft,
  listDrafts,
  newDraft,
  readDraft,
  rememberCurrent,
  saveDraft,
  startingDraft,
  type Draft,
} from '../drafts';

const text = (value: string): EveText => ({
  lines: [{ runs: [{ text: value }] }],
  base: DEFAULT_FONT,
});
const save = (draft: Draft): Draft => {
  const result = saveDraft(draft);
  if (result.kind === 'failed') throw new Error('没有存上');
  return result.draft;
};

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

describe('草稿', () => {
  it('存了能读回来，也能删掉', () => {
    const saved = save({ ...newDraft('fitting', text('甲')), name: '名字' });
    expect(readDraft(saved.id)).toEqual(saved);
    expect(listDrafts()).toHaveLength(1);
    deleteDraft(saved.id);
    expect(listDrafts()).toHaveLength(0);
  });

  it('同一份接着存不会多出来', () => {
    const first = save(newDraft('bio', text('甲')));
    const second = saveDraft({ ...first, text: text('乙') });
    expect(second.kind).toBe('saved');
    expect(listDrafts()).toHaveLength(1);
  });

  it('两个标签页改同一份时，后存的另存一份，两份都在', () => {
    const shared = save(newDraft('bio', text('原来')));
    save({ ...shared, text: text('标签页一') });
    const other = saveDraft({ ...shared, text: text('标签页二') });
    expect(other.kind).toBe('copied');
    expect(
      listDrafts()
        .map((draft) => draft.text.lines[0]!.runs[0]!.text)
        .sort(),
    ).toEqual(['标签页一', '标签页二'].sort());
  });

  it('在别处删掉的，接着写时另存', () => {
    const saved = save(newDraft('bio', text('甲')));
    deleteDraft(saved.id);
    expect(saveDraft(saved).kind).toBe('copied');
  });

  it('坏数据跳过', () => {
    localStorage.setItem('text-editor.draft.a', '{');
    localStorage.setItem('text-editor.draft.b', JSON.stringify({ use: 'bio', text: { lines: 3 } }));
    expect(listDrafts()).toEqual([]);
  });

  it('刷新后打开这个标签页正在写的那份', () => {
    const mine = save(newDraft('bio', text('甲')));
    vi.useFakeTimers({ now: Date.now() + 1000 });
    const newer = save(newDraft('bio', text('乙')));
    vi.useRealTimers();
    expect(startingDraft()?.id).toBe(newer.id);
    rememberCurrent(mine.id);
    expect(startingDraft()?.id).toBe(mine.id);
  });
});
