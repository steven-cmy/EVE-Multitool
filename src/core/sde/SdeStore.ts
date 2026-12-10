import { computed, ref } from 'vue';
import { defineStore } from 'pinia';
import { createSdeClient } from '@/core/sde/client';

/**
 * SDE 客户端状态。
 *
 * release 默认 'latest'；T4 只把「指定 release」的结构留好，不做切换历史版本的 UI。
 */
export const useSdeStore = defineStore('sde', () => {
  const release = ref('latest');

  const client = computed(() => createSdeClient({ release: release.value }));

  function setRelease(value: string) {
    release.value = value;
  }

  return { release, client, setRelease };
});
