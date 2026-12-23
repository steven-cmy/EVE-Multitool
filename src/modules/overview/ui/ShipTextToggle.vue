<template>
  <div class="ship-text">
    <div class="switches">
      <n-checkbox :checked="on" @update:checked="(next: boolean) => prefs.set(next)">{{
        $t('overview.shipText.toggle')
      }}</n-checkbox>
      <code :class="{ off: !on }">{{ SHIP_TEXT_LINE }}</code>
      <n-button v-if="supported" size="tiny" @click="prefs.pick()">{{
        $t('overview.shipText.pick')
      }}</n-button>
      <n-button v-if="prefs.linked.value" size="tiny" @click="prefs.unlink()">{{
        $t('overview.shipText.unlink')
      }}</n-button>
      <n-popover trigger="click" placement="bottom-end" :width="460">
        <template #trigger>
          <n-button size="tiny" type="primary">{{ $t('overview.shipText.how') }}</n-button>
        </template>
        <div class="how">
          <dl>
            <template v-for="[system, path] in PATHS" :key="system">
              <dt>{{ system }}</dt>
              <dd>
                <code>{{ path }}</code>
              </dd>
            </template>
          </dl>
          <p>{{ $t('overview.shipText.where') }}</p>
          <ol>
            <li>{{ $t('overview.shipText.close') }}</li>
            <li>
              {{ $t('overview.shipText.edit') }} <code>{{ SHIP_TEXT_LINE }}</code>
              <n-button size="tiny" @click="copy">{{
                copied ? $t('overview.shipText.copied') : $t('overview.shipText.copy')
              }}</n-button>
            </li>
            <li>{{ $t('overview.shipText.restart') }}</li>
          </ol>
          <p>{{ $t('overview.shipText.warning') }}</p>
        </div>
      </n-popover>
    </div>
    <span
      v-if="!supported || prefs.status.value !== 'none'"
      class="hint"
      role="status"
      :class="{ bad: problem }"
      >{{ $t(`overview.shipText.status.${supported ? prefs.status.value : 'unsupported'}`) }}</span
    >
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { SHIP_TEXT_LINE } from '@/modules/overview/domain/prefs';
import { copyText } from '@/shared/copyText';
import { canSaveInPlace } from './filePicker';
import { usePrefsFile } from './usePrefsFile';

/** “始终显示舰船文字”开关：选中 prefs.ini 后和那一行同步，否则只影响预览 */
const on = defineModel<boolean>('on', { required: true });

/** 默认安装的位置；“…”是随安装路径变化的前缀。Linux 指 Steam（Proton），应用编号 8500 */
const PATHS = [
  ['Windows', '%localappdata%\\CCP\\EVE\\…_tq_tranquility\\settings_Default\\prefs.ini'],
  ['macOS', '~/Library/Application Support/CCP/EVE/…_tranquility/settings_Default/prefs.ini'],
  [
    'Linux (Steam)',
    '~/.steam/steam/steamapps/compatdata/8500/pfx/drive_c/users/steamuser/AppData/Local/CCP/EVE/…_tq_tranquility/settings_Default/prefs.ini',
  ],
] as const;

const supported = canSaveInPlace();
const prefs = usePrefsFile(on);
const problem = computed(() => ['notOpened', 'wrong', 'failed'].includes(prefs.status.value));

const copied = ref(false);
async function copy() {
  copied.value = await copyText(SHIP_TEXT_LINE);
  setTimeout(() => (copied.value = false), 2000);
}
</script>

<style scoped>
.ship-text {
  display: grid;
  gap: var(--s3);
}
.switches {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--s4);
}
code {
  color: var(--muted);
  font-size: var(--t-sm);
  overflow-wrap: anywhere;
}
code.off {
  text-decoration: line-through;
}
.hint {
  color: var(--muted);
  font-size: var(--t-sm);
}
.bad {
  color: var(--warn);
}
.how {
  display: grid;
  gap: var(--s3);
  max-height: 60vh;
  overflow-y: auto;
  font-size: var(--t-sm);
}
dl {
  display: grid;
  grid-template-columns: max-content 1fr;
  gap: var(--s2) var(--s4);
}
dd {
  margin: 0;
}
dl,
ol {
  margin: 0;
}
ol {
  padding-left: 1.5em;
}
p {
  margin: 0;
}
</style>
