// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils';
import { NConfigProvider } from 'naive-ui';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { h } from 'vue';
import { createI18n } from 'vue-i18n';
import core from '@/core/i18n/zh-CN.json';
import EveTextEditor from '@/shared/eve-text/EveTextEditor.vue';
import { openTextEditor, takeReturnedText } from '@/shared/eve-text/handoff';
import { DEFAULT_FONT, type EveText } from '@/shared/eve-text/format';
import own from '../../i18n/zh-CN.json';
import { listDrafts } from '../../domain/drafts';
import TextEditorView from '../TextEditorView.vue';

const load = vi.hoisted(() => vi.fn());
const router = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock('vue-router', async (original) => ({
  ...(await original<object>()),
  useRouter: () => router,
}));
vi.mock('../../domain/load', () => ({ findDescriptions: load }));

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

  it('带着文字打开时另建一份草稿，不动正在写的；带回去的是改过的原文', async () => {
    const before = open();
    before.findComponent(EveTextEditor).vm.$emit('change', text('我写的'));
    before.unmount();

    const back = { path: '/fitting', context: { tabId: 'a' } };
    const markup = '<font size=12>描述</font>';
    const arrive = () =>
      openTextEditor(router as never, { markup, use: 'fitting', name: '裂谷级', back });
    void arrive();
    let page = open();
    await flushPromises();
    expect(page.find('.et-content').text()).toBe('描述');
    expect(listDrafts()).toHaveLength(2);
    const bring = () => page.findAll('button').find((el) => el.text() === '带回装配')!;
    // 刷新后仍然能带回
    page.unmount();
    page = open();
    await flushPromises();
    await bring().trigger('click');
    expect(router.push).toHaveBeenLastCalledWith('/fitting');
    // 没有改过，原样带回
    expect(takeReturnedText('/fitting')).toEqual({ ...back, markup });
    page.unmount();

    void arrive();
    page = open();
    await flushPromises();
    page.findComponent(EveTextEditor).vm.$emit('change', text('新的'));
    await flushPromises();
    await bring().trigger('click');
    expect(takeReturnedText('/fitting')?.markup).toBe(
      '<font size="15" color="#bfffffff">新的</font>',
    );
    page.unmount();
  });
});

it('压缩按钮写出能省多少，按下后字数变少、文字不变，再按恢复，草稿记住', async () => {
  const page = open();
  const editor = page.findComponent(EveTextEditor);
  const green = { text: '乙', color: '#ff00ff00' };
  editor.vm.replace({
    lines: [{ runs: [green, { text: ' ' }, green] }],
    base: DEFAULT_FONT,
  });
  await flushPromises();
  const used = () => Number(/[\d,]+/.exec(page.find('.counts b').text())![0].replace(',', ''));
  const before = used();
  const button = page.find('[data-test="minify"]');
  const saved = Number(/−(\d+)/.exec(button.text())![1]);
  await button.trigger('click');
  await flushPromises();
  expect(used()).toBe(before - saved);
  expect(page.find('.et-content').text()).toBe('乙 乙');
  await new Promise((done) => setTimeout(done, 450));
  expect(listDrafts()[0]!.short).toBe(true);
  await button.trigger('click');
  await flushPromises();
  expect(used()).toBe(before);
  page.unmount();
});
