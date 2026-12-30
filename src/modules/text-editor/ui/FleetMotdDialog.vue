<template>
  <n-modal
    :show="show"
    preset="card"
    class="send-dialog"
    :title="$t('textEditor.send.fleetTitle')"
    :mask-closable="false"
    @update:show="(value: boolean) => emit('update:show', value)"
  >
    <div class="send">
      <label class="field"
        >{{ $t('textEditor.send.from')
        }}<n-select
          v-model:value="characterId"
          size="small"
          :options="characterOptions"
          :disabled="busy"
      /></label>
      <template v-if="fleet?.state === 'ready'">
        <div class="field">
          <span>{{ $t('textEditor.send.motdNow') }}</span>
          <EveTextEditor
            v-if="fleet.motd"
            :key="fleet.motd"
            class="shown small"
            :initial="readMarkup(fleet.motd).text"
            v-bind="look"
          />
          <p v-else class="fine">{{ $t('textEditor.send.motdNone') }}</p>
        </div>
        <div class="field">
          <span>{{ $t('textEditor.send.motdNext', { count: number(used) }) }}</span>
          <EveTextEditor
            class="shown small"
            :initial="text"
            :motd-default="motdDefault"
            v-bind="look"
          />
        </div>
        <p v-if="used > spec.limit" class="problem" role="alert">
          {{ $t('textEditor.send.motdLong', { limit: number(spec.limit) }) }}
        </p>
        <p class="fine">{{ $t('textEditor.send.motdNote') }}</p>
      </template>
      <p v-else-if="loading" class="fine" role="status">{{ $t('textEditor.send.reading') }}</p>
      <p v-else-if="fleet" class="problem" role="alert">
        {{ $t(`textEditor.send.${fleet.state}`, { name: character?.name }) }}
      </p>
      <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
      <AuthHint v-if="lacking" v-bind="auth" />
      <div class="actions">
        <n-button
          v-if="!lacking && fleet?.state !== 'ready'"
          size="small"
          :loading="loading"
          @click="load"
          >{{ $t('textEditor.send.reload') }}</n-button
        >
        <span class="spacer"></span>
        <n-button
          size="small"
          type="primary"
          :loading="busy"
          :disabled="fleet?.state !== 'ready'"
          @click="submit"
          >{{ $t('textEditor.send.motdWrite') }}</n-button
        >
      </div>
    </div>
  </n-modal>
</template>

<script setup lang="ts">
import { computed, shallowRef, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { isAuthError, isEsiRequestError } from '@/core/esi/authed';
import { loadFleetMotd, writeFleetMotd, type FleetMotd } from '@/core/esi/fleet';
import { SCOPE_FLEET, SCOPE_FLEET_WRITE } from '@/core/esi/scopes';
import { askAuth, useAuth } from '@/core/sso/authPrompt';
import AuthHint from '@/shared/auth/AuthHint.vue';
import EveTextEditor from '@/shared/eve-text/EveTextEditor.vue';
import { markupLength, type EveText } from '@/shared/eve-text/format';
import { useSpec, type MotdDefault } from '@/shared/eve-text/uses';
import { readMarkup } from '@/shared/eve-text/view';
import { SEND_RESUME, useSend } from './useSend';

/** 写舰队 MOTD：先读现在的内容，和要写的并排给用户看，按下按钮才写，只写一次 */
const props = defineProps<{
  show: boolean;
  text: EveText;
  markup: string;
  motdDefault: MotdDefault;
  form?: { characterId?: number };
}>();
const emit = defineEmits<{ 'update:show': [value: boolean]; done: [notice: string] }>();

const { t, locale } = useI18n();
const number = (value: number) => value.toLocaleString(locale.value);
const { characterId, character, characterOptions, busy, problem, send } = useSend(
  props.form?.characterId,
);
const { need } = useAuth();

const spec = useSpec('fleetMotd');
const look = { use: 'fleetMotd', width: spec.width, mode: 'readonly' } as const;
const used = computed(() => markupLength(props.markup));

const auth = computed(() => ({
  scopes: [SCOPE_FLEET, SCOPE_FLEET_WRITE],
  reason: t('textEditor.send.auth.fleet'),
  characterId: characterId.value,
  resume: { action: SEND_RESUME, payload: { characterId: characterId.value } },
}));
const lacking = computed(() => !!need(auth.value.scopes, characterId.value));

const fleet = shallowRef<FleetMotd>();
const loading = ref(false);
let turn = 0;
async function load() {
  const id = characterId.value;
  const mine = ++turn;
  fleet.value = undefined;
  problem.value = '';
  loading.value = false;
  if (!id || lacking.value) return;
  loading.value = true;
  try {
    const found = await loadFleetMotd(id);
    if (mine === turn) fleet.value = found;
  } catch (error) {
    if (mine !== turn) return;
    problem.value =
      isEsiRequestError(error) && error.kind === 'rateLimited'
        ? t('textEditor.send.problem.rateLimited', { seconds: error.retryAfterSeconds ?? 60 })
        : t('textEditor.send.readFailed');
    if (isEsiRequestError(error) && isAuthError(error.kind)) {
      askAuth({ ...auth.value, refused: true });
    }
  } finally {
    if (mine === turn) loading.value = false;
  }
}
watch([characterId, lacking], load, { immediate: true });

async function submit() {
  const id = characterId.value;
  const now = fleet.value;
  if (!id || now?.state !== 'ready') return;
  if (await send('fleet', auth.value, () => writeFleetMotd(id, now.fleetId, props.markup))) {
    emit('done', t('textEditor.send.done.fleet'));
    emit('update:show', false);
  } else {
    // 要再写就重新读一次、重新看过
    fleet.value = undefined;
  }
}
</script>

<style src="./send.css"></style>
