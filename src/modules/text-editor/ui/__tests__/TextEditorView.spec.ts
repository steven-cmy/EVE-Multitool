// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils';
import { NConfigProvider } from 'naive-ui';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { h } from 'vue';
import { createI18n } from 'vue-i18n';
import core from '@/core/i18n/zh-CN.json';
import EveTextEditor from '@/shared/eve-text/EveTextEditor.vue';
import { DEFAULT_FONT, type EveText } from '@/shared/eve-text/format';
import own from '../../i18n/zh-CN.json';
import { listDrafts } from '../../domain/drafts';
import TextEditorView from '../TextEditorView.vue';

const load = vi.hoisted(() => vi.fn());
vi.mock('../../domain/load', () => ({ findDescriptions: load }));
vi.mock('@/modules/intel', () => ({ IntelError: class extends Error {} }));

const text = (value: string): EveText => ({
  lines: [{ runs: [{ text: value }] }],
  base: DEFAULT_FONT,
});
const open = () => {
  const i18n = createI18n({
    legacy: false,
    locale: 'zh-CN',
    messages: { 'zh-CN': { ...core, ...own } },
  });
  return mount(
    { render: () => h(NConfigProvider, null, () => h(TextEditorView)) },
    {
      attachTo: document.body,
      global: { plugins: [i18n] },
    },
  );
};

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  document.body.innerHTML = '';
});

describe('文本编辑器页面', () => {
  it('写了就存草稿，超出上限时标红，复制按钮仍可用', async () => {
    const page = open();
    page.findComponent(EveTextEditor).vm.$emit('change', text('字'.repeat(2500)));
    await flushPromises();
    const counts = page.find('[role="status"]');
    expect(counts.classes()).toContain('over');
    expect(counts.text()).toContain('可见 2,500 字');
    const copy = page.findAll('button').find((button) => button.text() === '复制')!;
    expect(copy.attributes('disabled')).toBeUndefined();
    page.unmount();
    expect(listDrafts()).toHaveLength(1);
  });

  it('空白页不留草稿', () => {
    open().unmount();
    expect(listDrafts()).toHaveLength(0);
  });

  it('已有内容时，读入先问；另建草稿后两份都在', async () => {
    const page = open();
    page.findComponent(EveTextEditor).vm.$emit('change', text('我写的'));
    load.mockResolvedValue([
      {
        kind: 'character',
        id: 1,
        name: '某人',
        use: 'bio',
        parsed: { text: text('读入的'), dropped: [] },
      },
    ]);
    await page.find('.load input').setValue('某人');
    await page.find('.load').trigger('submit');
    await flushPromises();
    const button = [...document.querySelectorAll('button')].find(
      (el) => el.textContent === '另建草稿',
    )!;
    expect(button).toBeTruthy();
    button.click();
    await flushPromises();
    expect(page.find('.et-content').text()).toBe('读入的');
    page.unmount();
    expect(
      listDrafts()
        .map((draft) => draft.text.lines[0]!.runs[0]!.text)
        .sort(),
    ).toEqual(['我写的', '读入的'].sort());
  });
});
