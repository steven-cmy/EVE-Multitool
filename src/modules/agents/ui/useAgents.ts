import { computed, onScopeDispose, ref, shallowRef, watch } from 'vue';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import type { AgentData } from '../domain/data';
import { loadAgentData } from '../domain/load';

/** 全站共用一份；换语言时，新的读到之前还是旧的 */
const data = shallowRef<AgentData>();
const error = ref<string>();
let wanted: string | undefined;

const read = async (lang: string) => {
  wanted = lang;
  error.value = undefined;
  try {
    const next = await loadAgentData(lang);
    if (wanted === lang) data.value = next;
  } catch (reason) {
    if (wanted === lang) error.value = (reason as Error).message;
  }
};

/** 代理人数据，名字跟着界面语言变。`when` 返回 false 时先不下载 */
export function useAgents(when: () => boolean = () => true) {
  const language = useLanguageStore();
  const lang = computed(() => language.getNameLang());
  const load = () => read(lang.value);
  const stop = watch(
    [lang, when],
    ([, on]) => {
      if (on) void load();
    },
    { immediate: true },
  );
  onScopeDispose(stop);
  return { data, error, load, lang };
}
