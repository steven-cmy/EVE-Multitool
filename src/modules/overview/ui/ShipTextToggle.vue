<template>
  <div class="ship-text">
    <div class="switches">
      <n-checkbox :checked="on" @update:checked="(next: boolean) => emit('update:on', next)">{{
        $t('overview.shipText.toggle')
      }}</n-checkbox>
      <code :class="{ off: !on }">prefs.ini: {{ SHIP_TEXT_LINE }}</code>
    </div>
    <div class="switches">
      <n-button size="tiny" type="primary" @click="copy('command')">{{
        copied === 'command' ? $t('overview.shipText.copied') : $t('overview.shipText.command')
      }}</n-button>
      <label class="profile hint">
        {{ $t('overview.shipText.profile') }} settings_
        <n-input
          v-model:value="profileName"
          size="tiny"
          placeholder="Default"
          :input-props="{ 'aria-label': $t('overview.shipText.profile') }"
        />
      </label>
    </div>
    <p class="hint">{{ $t('overview.shipText.run') }}</p>
    <details class="hint">
      <summary>{{ $t('overview.shipText.how') }}</summary>
      <p>
        {{ $t('overview.shipText.where') }} <code>{{ FOLDER }}</code>
      </p>
      <p>{{ $t('overview.shipText.warning') }}</p>
      <pre>{{ command }}</pre>
      <p>{{ $t('overview.shipText.manual') }}</p>
      <div class="switches">
        <n-button size="tiny" @click="picker?.click()">{{ $t('overview.shipText.open') }}</n-button>
        <input
          ref="picker"
          type="file"
          accept=".ini"
          class="file"
          :aria-label="$t('overview.shipText.open')"
          @change="onPick"
        />
        <n-button v-if="source !== undefined" size="tiny" :disabled="!changed" @click="download">{{
          $t('overview.shipText.save')
        }}</n-button>
        <n-button size="tiny" @click="copy('line')">{{
          copied === 'line' ? $t('overview.shipText.copied') : $t('overview.shipText.copy')
        }}</n-button>
        <span v-if="source !== undefined" class="hint">{{
          changed ? $t('overview.shipText.changed') : $t('overview.shipText.same')
        }}</span>
      </div>
      <n-alert v-if="wrong" type="error" closable @close="wrong = false">{{
        $t('overview.shipText.wrong')
      }}</n-alert>
    </details>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import {
  bytesToText,
  looksLikePrefs,
  readShipText,
  SHIP_TEXT_LINE,
  shipTextCommand,
  textToBytes,
  writeShipText,
} from '@/modules/overview/domain/prefs';
import { copyText } from '@/shared/copyText';

/** “始终显示舰船文字”开关：同时决定预览，并读写客户端 prefs.ini 里的那一行 */
const props = defineProps<{ on: boolean }>();
const emit = defineEmits<{ 'update:on': [on: boolean] }>();

const FOLDER = '%localappdata%\\CCP\\EVE\\…_tq_tranquility\\settings_Default\\prefs.ini';
const MAX_BYTES = 1_000_000;

const profileName = ref('');
const command = computed(() => shipTextCommand(props.on, profileName.value));

const picker = ref<HTMLInputElement>();
/** 打开的 prefs.ini；只留在内存里，不存进浏览器 */
const source = ref<string>();
const wrong = ref(false);
const changed = computed(
  () => source.value !== undefined && readShipText(source.value) !== props.on,
);

async function onPick(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  const text = file.size > MAX_BYTES ? '' : bytesToText(new Uint8Array(await file.arrayBuffer()));
  wrong.value = !looksLikePrefs(text);
  if (wrong.value) return;
  source.value = text;
  emit('update:on', readShipText(text));
}

function download() {
  if (source.value === undefined) return;
  source.value = writeShipText(source.value, props.on);
  const url = URL.createObjectURL(
    new Blob([textToBytes(source.value)], { type: 'application/octet-stream' }),
  );
  const link = document.createElement('a');
  link.href = url;
  link.download = 'prefs.ini';
  link.click();
  URL.revokeObjectURL(url);
}

const copied = ref<'command' | 'line'>();
async function copy(what: 'command' | 'line') {
  const done = await copyText(what === 'command' ? command.value : SHIP_TEXT_LINE);
  copied.value = done ? what : undefined;
  setTimeout(() => (copied.value = undefined), 2000);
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
.file {
  display: none;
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
summary {
  cursor: pointer;
}
details > * {
  margin: var(--s3) 0;
}
p {
  margin: 0;
}
pre {
  max-height: 120px;
  overflow: auto;
  padding: var(--s3);
  border: 1px solid var(--line-soft);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.profile {
  display: inline-flex;
  align-items: center;
  gap: var(--s2);
  white-space: nowrap;
}
.profile :deep(.n-input) {
  width: 110px;
}
</style>
