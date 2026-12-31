import { baseKeymap } from 'prosemirror-commands';
import { history, redo, undo } from 'prosemirror-history';
import { keymap } from 'prosemirror-keymap';
import { EditorState, Plugin, PluginKey, type Transaction } from 'prosemirror-state';
import { Decoration, DecorationSet, EditorView } from 'prosemirror-view';
import { unwrapPython } from '@/shared/eve-html/python';
import {
  markupSlice,
  plainSlice,
  replaceDocument,
  splitLine,
  toggleFlag,
  typingMarks,
  type Match,
} from './commands';
import { endFont, isEmptyDocument, marksOf, plainText, schema, toDocument } from './document';
import { DEFAULT_FONT, parseEveText, type EveText, type ParsedText } from './format';

const GAME_TAG =
  /<(?:br|b|i|u|t|a|font|fontsize|color|url|loc|hint|letterspace|center|left|right|uppercase)(?=[\s=:>/])[^<>]*>/i;

/** 粘贴进来的文字带不带游戏标签 */
export const hasGameTags = (text: string): boolean => GAME_TAG.test(text);

export const readMarkup = (text: string): ParsedText => parseEveText(unwrapPython(text));

/** 从本编辑器复制的内容 */
const OWN_CLIPBOARD = /data-pm-slice="[^"]*line|data-et-line/;

interface Extra {
  matches: Match[];
  current: number;
  blurred: boolean;
}
export const extraKey = new PluginKey<Extra>('eve-text');

/** 行高由这一行的字决定，段落自己的字号取最小的，免得小字的行被撑高 */
const lineSizes = new WeakMap<object, number>();
const lineSize = (line: EditorState['doc']): number => {
  let size = lineSizes.get(line);
  if (!size) {
    const sizes: number[] = [];
    line.forEach((node) => {
      sizes.push(schema.marks.size.isInSet(node.marks)?.attrs.value ?? DEFAULT_FONT.size);
    });
    size = sizes.length ? Math.min(...sizes) : (line.attrs.end?.size ?? DEFAULT_FONT.size);
    lineSizes.set(line, size!);
  }
  return size!;
};

const looks = new Plugin<Extra>({
  key: extraKey,
  state: {
    init: () => ({ matches: [], current: -1, blurred: false }),
    apply: (tr, value) => ({ ...value, ...(tr.getMeta(extraKey) as Partial<Extra> | undefined) }),
  },
  props: {
    decorations(state) {
      const { matches, current, blurred } = extraKey.getState(state)!;
      const { from, to, empty } = state.selection;
      const out: Decoration[] = [];
      state.doc.forEach((line, pos) => {
        out.push(
          Decoration.node(pos, pos + line.nodeSize, { style: `font-size: ${lineSize(line)}px` }),
        );
      });
      const size = state.doc.content.size;
      matches.forEach((match, index) => {
        if (match.to > size) return;
        const name = index === current ? 'et-match et-match-current' : 'et-match';
        out.push(Decoration.inline(match.from, match.to, { class: name }));
      });
      // 焦点在工具栏的输入框里时，仍然看得出选中了哪里
      if (blurred && !empty) out.push(Decoration.inline(from, to, { class: 'et-selected' }));
      return DecorationSet.create(state.doc, out);
    },
    handleDOMEvents: {
      focus: (view) => {
        view.dispatch(view.state.tr.setMeta(extraKey, { blurred: false }));
        return false;
      },
      blur: (view) => {
        view.dispatch(view.state.tr.setMeta(extraKey, { blurred: true }));
        return false;
      },
    },
  },
});

/** 光标停在空行时，接着打的字用这一行的格式；把一行删空时，格式留在空行上 */
const keepStyle = (composing: () => boolean) =>
  new Plugin({
    appendTransaction(transactions, before, state) {
      const { $from, empty } = state.selection;
      const line = $from.parent;
      // 输入法组字期间改动所在的行会打断它
      if (composing() || !empty || line.content.size || state.storedMarks) return null;
      let { end } = line.attrs;
      const tr = state.tr;
      if (!end && transactions.some((t) => t.docChanged && t.getMeta('history$') === undefined)) {
        const old = before.selection.$from;
        if (old.parent.content.size && before.doc.childCount === state.doc.childCount) {
          end = endFont(old.nodeAfter?.marks ?? old.marks());
          if (end) tr.setNodeAttribute($from.before(), 'end', end);
        }
      }
      return end ? tr.setStoredMarks(marksOf(end)) : null;
    },
  });

const flagKey =
  (flag: Parameters<typeof toggleFlag>[1]) =>
  (state: EditorState, dispatch?: (tr: Transaction) => void) => {
    dispatch?.(toggleFlag(state, flag));
    return true;
  };

export interface EditorOptions {
  text: EveText;
  label: string;
  /** 只显示，不能改 */
  readonly?: boolean;
  onChange: (state: EditorState, docChanged: boolean) => void;
  /** 粘贴的文字里有游戏不保留的格式 */
  onDropped: (parsed: ParsedText) => void;
}

export function createEditor(place: HTMLElement, options: EditorOptions): EditorView {
  const plugins = [
    looks,
    keepStyle(() => view?.composing ?? false),
    history(),
    keymap({
      'Mod-z': undo,
      'Mod-y': redo,
      'Shift-Mod-z': redo,
      'Mod-b': flagKey('bold'),
      'Mod-i': flagKey('italic'),
      'Mod-u': flagKey('underline'),
      Enter: splitLine,
      'Shift-Enter': splitLine,
    }),
    keymap(baseKeymap),
  ];
  // clipboardTextParser 只在剪贴板没有网页内容、或按着 Shift 粘贴时调用，紧接着就是 handlePaste
  let asPlain = false;
  const view: EditorView = new EditorView(place, {
    state: EditorState.create({ doc: toDocument(options.text), plugins }),
    editable: () => !options.readonly,
    attributes: {
      class: 'et-content',
      role: 'textbox',
      'aria-multiline': 'true',
      'aria-label': options.label,
      ...(options.readonly ? { 'aria-readonly': 'true' } : {}),
      spellcheck: 'false',
      autocapitalize: 'off',
      'data-own-names': '',
    },
    dispatchTransaction(tr) {
      const state = view.state.apply(tr);
      view.updateState(state);
      options.onChange(state, tr.docChanged);
    },
    clipboardTextSerializer: plainText,
    clipboardTextParser(text, _context, plain) {
      asPlain = plain;
      if (plain || !hasGameTags(text)) return plainSlice(text, typingMarks(view.state));
      return markupSlice(readMarkup(text).text);
    },
    handlePaste(_, event) {
      const plain = asPlain;
      asPlain = false;
      const data = event.clipboardData;
      const text = data?.getData('text/plain');
      if (!text || (!plain && OWN_CLIPBOARD.test(data?.getData('text/html') ?? ''))) return false;
      const { state } = view;
      let tr: Transaction;
      if (!plain && hasGameTags(text)) {
        const parsed = readMarkup(text);
        options.onDropped(parsed);
        tr = isEmptyDocument(state.doc)
          ? replaceDocument(state, parsed.text)
          : state.tr.replaceSelection(markupSlice(parsed.text));
      } else {
        const marks = typingMarks(state);
        tr = state.tr.replaceSelection(plainSlice(text, marks)).setStoredMarks(marks);
      }
      view.dispatch(tr.scrollIntoView().setMeta('paste', true).setMeta('uiEvent', 'paste'));
      return true;
    },
  });
  return view;
}
