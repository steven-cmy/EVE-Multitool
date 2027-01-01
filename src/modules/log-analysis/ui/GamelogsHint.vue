<script setup lang="ts">
import HelpHint from '@/shared/ui/HelpHint.vue';
import { computed, ref } from 'vue';

/**
 * 各系统的默认日志位置。浏览器的“选文件/选文件夹”对话框不允许网页指定任意起始路径，
 * 所以这里把路径列出来，一键复制，粘贴到系统对话框的地址栏/文件名框里即可。
 */
const OS = [
  { id: 'win', path: '%USERPROFILE%\\Documents\\EVE\\logs\\Gamelogs', how: 'win' },
  { id: 'mac', path: '~/Documents/EVE/logs/Gamelogs', how: 'mac' },
  { id: 'linux', path: '~/.local/share/Steam/steamapps/compatdata/8500/pfx/drive_c/users/steamuser/My Documents/EVE/logs/Gamelogs', how: 'linux' },
] as const;
const detected = (): 'win' | 'mac' | 'linux' => {
  const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent;
  return /Mac/i.test(ua) ? 'mac' : /Linux|X11/i.test(ua) && !/Android/i.test(ua) ? 'linux' : 'win';
};
const mine = detected();
const showAll = ref(false);
const list = computed(() => (showAll.value ? OS : OS.filter((o) => o.id === mine)));
const copied = ref('');
async function copy(path: string) {
  try {
    await navigator.clipboard.writeText(path);
    copied.value = path;
    setTimeout(() => (copied.value = ''), 1500);
  } catch {
    /* 剪贴板不可用时用户可手动选中复制 */
  }
}
</script>

<template>
  <div class="log-hint">
    <div v-for="o in list" :key="o.id" class="log-hint-row">
      <span class="log-note">{{ $t(`log.hint.${o.how}`) }}</span>
      <code>{{ o.path }}</code>
      <n-button size="tiny" @click="copy(o.path)">{{ copied === o.path ? $t('log.hint.copied') : $t('log.hint.copy') }}</n-button>
    </div>
    <a class="log-note" href="#" @click.prevent="showAll = !showAll">{{ $t(showAll ? 'log.hint.less' : 'log.hint.other') }}</a>
    <p class="log-note">
      {{ $t('log.hint.limitShort') }}
      <HelpHint :label="$t('help.controls')">{{ $t('log.hint.limit') }}</HelpHint>
    </p>
  </div>
</template>
