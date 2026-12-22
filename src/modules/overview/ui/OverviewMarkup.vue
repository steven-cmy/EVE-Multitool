<script lang="ts">
import { computed, defineComponent, h, type VNode } from 'vue';
import { eveColorToCss, parseEveHtml, type EveNode } from '@/shared/eve-html/parse';

/** 总览里的标记文本（标签页名、预设名、舰船标签）：颜色、字号、粗斜下划线，保留换行 */
const render = (node: EveNode): VNode | string => {
  if (node.type === 'text') return node.value;
  const children = node.children.map(render);
  if (node.tag === 'b' || node.tag === 'i' || node.tag === 'u') return h(node.tag, children);
  if (node.tag === 'br') return h('br');
  const style: Record<string, string> = {};
  // 也认颜色名：<color=green>
  const raw = node.attrs.color ?? '';
  const color = eveColorToCss(raw) ?? (/^[a-z]+$/i.test(raw) ? raw : undefined);
  if (color) style.color = color;
  const size = Number.parseFloat(node.attrs.fontsize ?? node.attrs.size ?? '');
  if (size > 0) style.fontSize = `${Math.min(40, Math.max(6, size))}px`;
  return h('span', { style }, children);
};

export default defineComponent({
  name: 'OverviewMarkup',
  props: { text: { type: String, default: '' } },
  setup(props) {
    const nodes = computed(() => parseEveHtml(props.text));
    return () => h('span', { class: 'overview-markup' }, nodes.value.map(render));
  },
});
</script>

<style scoped>
.overview-markup {
  white-space: pre-wrap;
}
</style>
