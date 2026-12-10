<script lang="ts">
import { computed, defineComponent, h, type VNode } from 'vue';
import { RouterLink } from 'vue-router';
import { eveColorToCss, parseEveHtml, type EveElement, type EveNode } from '@/shared/eve-html/parse';

const linkTarget = (element: EveElement): string | undefined => {
  const raw = element.attrs.href ?? element.attrs.url ?? element.attrs[element.tag];
  if (!raw) {
    return undefined;
  }
  const value = raw.trim();
  return /^https?:\/\//i.test(value) ? value : undefined;
};

const showInfoType = (element: EveElement): number | undefined => {
  const raw = element.attrs.href ?? element.attrs.url ?? element.attrs[element.tag];
  const match = /^showinfo:(\d+)/i.exec(raw ?? '');
  return match ? Number(match[1]) : undefined;
};

const styleFor = (element: EveElement): Record<string, string> => {
  const style: Record<string, string> = {};
  const { attrs } = element;
  const color = eveColorToCss(attrs.color ?? attrs[element.tag]);
  if (color) {
    style.color = color;
  }
  const sizeRaw = attrs.size ?? (element.tag === 'fontsize' ? attrs.fontsize : undefined);
  if (sizeRaw) {
    const size = Number.parseFloat(sizeRaw);
    if (Number.isFinite(size) && size > 0) {
      style.fontSize = `${Math.min(32, Math.max(8, (size / 12) * 100))}%`;
    }
  }
  if (attrs.letterspace) {
    style.letterSpacing = `${attrs.letterspace}px`;
  }
  return style;
};

const renderNode = (node: EveNode): VNode | string => {
  if (node.type === 'text') {
    return node.value;
  }
  const { tag, attrs } = node;
  const children = node.children.map(renderNode);
  const style = styleFor(node);
  if (tag === 'br') {
    return h('br');
  }
  if (tag === 'b' || tag === 'i' || tag === 'u') {
    return h(tag, { style }, children);
  }
  if (tag === 'uppercase') {
    return h('span', { style: { ...style, textTransform: 'uppercase' } }, children);
  }
  if (tag === 'left' || tag === 'right' || tag === 'center') {
    return h('div', { style: { ...style, textAlign: tag } }, children);
  }
  if (tag === 't') {
    return h('span', { class: 'eve-html-tab' });
  }
  if (tag === 'a' || tag === 'url') {
    const external = linkTarget(node);
    if (external) {
      return h(
        'a',
        { href: external, target: '_blank', rel: 'noopener noreferrer', style },
        children,
      );
    }
    const typeID = showInfoType(node);
    if (typeID && typeID > 0) {
      return h(
        RouterLink,
        { to: { name: 'types-showinfo', params: { typeid: typeID } }, style },
        () => children,
      );
    }
    return h('span', { style }, children);
  }
  if (tag === 'font' || tag === 'fontsize' || tag === 'color' || tag === 'letterspace') {
    return h('span', { style }, children);
  }
  if (tag === 'hint' || tag === 'localized') {
    return h('span', { title: attrs.hint, style }, children);
  }
  return h('span', {}, children);
};

export default defineComponent({
  name: 'EveHtml',
  props: {
    text: { type: String, default: '' },
  },
  setup(props) {
    const nodes = computed(() => parseEveHtml(props.text));
    return () => h('div', { class: 'eve-html' }, nodes.value.map(renderNode));
  },
});
</script>

<style scoped>
.eve-html {
  line-height: 1.5;
  overflow-wrap: anywhere;
}

.eve-html :deep(a) {
  color: var(--accent);
  text-decoration: underline;
}

.eve-html-tab {
  display: inline-block;
  width: 1em;
}
</style>
