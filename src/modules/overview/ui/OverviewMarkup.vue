<script lang="ts">
import { computed, defineComponent, h } from 'vue';
import { markupRuns, type Run } from '@/modules/overview/domain/markup';

/** 总览里的标记文本（标签页名、预设名、舰船标签）：颜色、字号、粗斜下划线，保留换行 */
const render = (run: Run) => {
  const style: Record<string, string> = {};
  if (run.color) style.color = run.color;
  if (run.size && run.size > 0) style.fontSize = `${Math.min(40, Math.max(6, run.size))}px`;
  if (run.bold) style.fontWeight = 'bold';
  if (run.italic) style.fontStyle = 'italic';
  if (run.underline) style.textDecoration = 'underline';
  return Object.keys(style).length ? h('span', { style }, run.text) : run.text;
};

export default defineComponent({
  name: 'OverviewMarkup',
  props: { text: { type: String, default: '' } },
  setup(props) {
    const runs = computed(() => markupRuns(props.text));
    return () => h('span', { class: 'overview-markup' }, runs.value.map(render));
  },
});
</script>

<style scoped>
.overview-markup {
  white-space: pre-wrap;
}
</style>
