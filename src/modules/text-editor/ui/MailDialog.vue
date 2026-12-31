<template>
  <n-modal
    :show="show"
    preset="card"
    class="send-dialog"
    :title="$t('textEditor.send.mailTitle')"
    :mask-closable="false"
    @update:show="(value: boolean) => emit('update:show', value)"
  >
    <form v-if="!checking" class="send" @submit.prevent="review">
      <label class="field"
        >{{ $t('textEditor.send.from')
        }}<n-select v-model:value="characterId" size="small" :options="characterOptions"
      /></label>
      <div class="field">
        <label :for="whoId">{{ $t('textEditor.send.to') }}</label>
        <div v-if="recipients.length" class="chips">
          <n-tag
            v-for="item in recipients"
            :key="item.id"
            size="small"
            closable
            @close="recipients = recipients.filter(({ id }) => id !== item.id)"
            >{{ $t(`textEditor.links.entity.${item.kind}`, { name: item.name }) }}</n-tag
          >
        </div>
        <div class="ask">
          <n-input
            v-model:value="who"
            size="small"
            :placeholder="$t('textEditor.links.input.entity')"
            :input-props="{ id: whoId }"
            @keydown.enter.prevent="look"
          />
          <n-button size="small" :loading="looking" :disabled="!who.trim()" @click="look">{{
            $t('textEditor.send.add')
          }}</n-button>
        </div>
        <div v-if="matches.length" class="chips" role="group">
          <n-button v-for="item in matches" :key="item.id" size="tiny" @click="add(item)">{{
            $t(`textEditor.links.entity.${item.kind}`, { name: item.text })
          }}</n-button>
        </div>
        <p v-if="lookProblem" class="problem" role="alert">{{ lookProblem }}</p>
        <p v-if="groups > 1" class="problem" role="alert">
          {{ $t('textEditor.send.oneGroup') }}
        </p>
        <p v-if="recipients.length > MAIL_LIMITS.recipients" class="problem" role="alert">
          {{ $t('textEditor.send.tooMany', { max: MAIL_LIMITS.recipients }) }}
        </p>
      </div>
      <label class="field"
        >{{ $t('textEditor.send.subject')
        }}<n-input v-model:value="subject" size="small" :maxlength="MAIL_LIMITS.subject"
      /></label>
      <p v-if="used > MAIL_LIMITS.body" class="problem" role="alert">
        {{
          $t('textEditor.send.tooLong', {
            count: number(used - MAIL_LIMITS.body),
            max: number(MAIL_LIMITS.body),
          })
        }}
      </p>
      <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
      <n-button class="start" size="small" type="primary" attr-type="submit" :disabled="!ready">{{
        $t('textEditor.send.review')
      }}</n-button>
    </form>

    <div v-else class="send">
      <dl>
        <dt>{{ $t('textEditor.send.from') }}</dt>
        <dd>{{ character?.name }}</dd>
        <dt>{{ $t('textEditor.send.to') }}</dt>
        <dd class="chips">
          <n-tag v-for="item in checking.recipients" :key="item.id" size="small">{{
            $t(`textEditor.links.entity.${item.kind}`, { name: item.name })
          }}</n-tag>
        </dd>
        <dt>{{ $t('textEditor.send.subject') }}</dt>
        <dd>{{ checking.subject }}</dd>
        <dt>{{ $t('textEditor.send.body') }}</dt>
        <dd>
          {{ $t('textEditor.count', { used: number(used), limit: number(MAIL_LIMITS.body) }) }}
        </dd>
      </dl>
      <EveTextEditor
        class="shown"
        :initial="text"
        use="mail"
        :width="useSpec('mail').width"
        mode="readonly"
      />
      <p class="fine">{{ $t('textEditor.send.openNote') }}</p>
      <p v-if="needsSelf(checking.recipients)" class="fine">
        {{ $t('textEditor.send.selfNote') }}
      </p>
      <p class="fine">{{ $t('textEditor.send.directNote') }}</p>
      <div class="actions">
        <n-button size="small" :disabled="busy" @click="checking = undefined">{{
          $t('textEditor.send.back')
        }}</n-button>
        <span class="spacer"></span>
        <n-button size="small" :disabled="busy" @click="submit('mail')">{{
          $t('textEditor.send.direct')
        }}</n-button>
        <n-button size="small" type="primary" :disabled="busy" @click="submit('window')">{{
          $t('textEditor.send.open')
        }}</n-button>
      </div>
    </div>
  </n-modal>
</template>

<script lang="ts">
import type { MailRecipient } from '@/core/esi/mail';

/** 填过的内容，要能存成 JSON（授权时离开页面，回来接着填） */
export interface MailForm {
  characterId?: number;
  recipients: (MailRecipient & { name: string })[];
  subject: string;
}
</script>

<script setup lang="ts">
import { computed, ref, shallowRef, useId } from 'vue';
import { useI18n } from 'vue-i18n';
import {
  MAIL_LIMITS,
  mailGroups,
  needsSelf,
  openMailWindow,
  sendMail,
  type Mail,
} from '@/core/esi/mail';
import { SCOPE_MAIL_SEND, SCOPE_OPEN_WINDOW } from '@/core/esi/scopes';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import EveTextEditor from '@/shared/eve-text/EveTextEditor.vue';
import { markupLength, type EveText } from '@/shared/eve-text/format';
import { useSpec } from '@/shared/eve-text/uses';
import { findEntities, type FoundEntity } from '../domain/findTarget';
import { SEND_RESUME, useSend } from './useSend';

/**
 * 发邮件：填收件人和标题 → 预览 → 在游戏里打开，或直接发送。
 * 预览的内容就是发出去的内容；要改就回上一步，改完重新预览。失败后也回上一步，不会接着再发。
 */
const props = defineProps<{ show: boolean; text: EveText; markup: string; form?: MailForm }>();
const emit = defineEmits<{ 'update:show': [value: boolean]; done: [notice: string] }>();

const { t, locale } = useI18n();
const number = (value: number) => value.toLocaleString(locale.value);
const language = useLanguageStore();
const { characterId, character, characterOptions, busy, problem, send } = useSend(
  props.form?.characterId,
);

const whoId = useId();
const recipients = ref(props.form?.recipients ?? []);
const subject = ref(props.form?.subject ?? '');
const used = computed(() => markupLength(props.markup));
const groups = computed(() => mailGroups(recipients.value).length);
const ready = computed(
  () =>
    !!character.value &&
    recipients.value.length > 0 &&
    recipients.value.length <= MAIL_LIMITS.recipients &&
    groups.value <= 1 &&
    !!subject.value.trim() &&
    used.value <= MAIL_LIMITS.body,
);

// ---------- 收件人 ----------

const who = ref('');
const looking = ref(false);
const lookProblem = ref('');
const matches = shallowRef<FoundEntity[]>([]);
async function look() {
  if (looking.value || !who.value.trim()) return;
  looking.value = true;
  lookProblem.value = '';
  matches.value = [];
  try {
    const found = await findEntities(who.value, language.getNameLang());
    if (found.length === 1) add(found[0]!);
    else if (found.length) matches.value = found;
    else lookProblem.value = t('textEditor.links.entityNone');
  } catch (error) {
    console.warn('Recipient lookup failed:', (error as Error)?.message);
    lookProblem.value = t('textEditor.links.failed');
  } finally {
    looking.value = false;
  }
}
function add({ kind, id, text }: FoundEntity) {
  if (!recipients.value.some((item) => item.id === id)) {
    recipients.value = [...recipients.value, { kind, id, name: text }];
  }
  matches.value = [];
  who.value = '';
}

// ---------- 预览和发送 ----------

const checking = shallowRef<Mail & MailForm>();
function review() {
  if (!ready.value) return;
  problem.value = '';
  checking.value = {
    characterId: characterId.value,
    recipients: recipients.value,
    subject: subject.value,
    body: props.markup,
  };
}
async function submit(way: 'mail' | 'window') {
  const mail = checking.value;
  if (!mail?.characterId) return;
  const { characterId: from, body, ...rest } = mail;
  const auth = {
    scopes: [way === 'mail' ? SCOPE_MAIL_SEND : SCOPE_OPEN_WINDOW],
    reason: t(`textEditor.send.auth.${way}`),
    characterId: from,
    resume: { action: SEND_RESUME, payload: { characterId: from, ...rest } satisfies MailForm },
  };
  const done = await send(way, auth, () =>
    (way === 'mail' ? sendMail : openMailWindow)(from, { ...rest, body }),
  );
  if (done) {
    emit('done', t(`textEditor.send.done.${way}`));
    emit('update:show', false);
  } else if (problem.value) {
    checking.value = undefined;
  }
}
</script>

<style src="./send.css"></style>
