<script lang="ts">
import { computed, defineComponent, h, type VNode } from 'vue';
import { RouterLink, type RouteLocationRaw } from 'vue-router';
import { intelRoute } from '@/shared/entity/intelRoute';
import { outboundHref } from '@/shared/link/outbound';
import OutboundLink from '@/shared/link/OutboundLink.vue';
import {
  eveColorToCss,
  parseEveHtml,
  type EveElement,
  type EveNode,
} from '@/shared/eve-html/parse';

const linkTarget = (element: EveElement): string | undefined => {
  const raw = element.attrs.href ?? element.attrs.url ?? element.attrs[element.tag];
  if (!raw) {
    return undefined;
  }
  return outboundHref(raw);
};

/** 这些类型写的是某一个星系、星域、势力等，不是物品；这里没有页面的只写文字 */
const NOT_ITEMS = new Set([1, 3, 4, 5, 30]);
const CORPORATION = 2;
const showInfoRoute = (element: EveElement): RouteLocationRaw | undefined => {
  const raw = element.attrs.href ?? element.attrs.url ?? element.attrs[element.tag];
  const [, type = 0, id = 0] = (/^showinfo:(\d+)(?:\/\/(\d+))?/i.exec(raw ?? '') ?? []).map(Number);
  if (!type || (id && NOT_ITEMS.has(type))) return undefined;
  if (id && type === CORPORATION) return intelRoute('corporation', id);
  return { name: 'types-showinfo', params: { typeid: type } };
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
      return h(OutboundLink, { href: external, style }, () => children);
    }
    const to = showInfoRoute(node);
    if (to) return h(RouterLink, { to, style }, () => children);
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
