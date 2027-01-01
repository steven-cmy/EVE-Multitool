<template>
  <div class="saved">
    <p v-if="!links.length" class="fine">{{ $t('textEditor.links.savedNone') }}</p>
    <ul v-else class="list">
      <li v-for="link in links" :key="link.href">
        <template v-if="renaming?.href === link.href">
          <n-input
            v-model:value="renaming.name"
            size="small"
            :input-props="{ 'aria-label': $t('textEditor.links.name') }"
            @keydown.enter.prevent="rename"
          />
          <n-button size="small" :disabled="!renaming.name.trim()" @click="rename">{{
            $t('textEditor.links.save')
          }}</n-button>
        </template>
        <template v-else>
          <button
            type="button"
            class="insert"
            :title="link.href"
            @click="emit('insert', { href: link.href, text: selected || link.text })"
          >
            <b :style="{ color: cssColor(linkColor(link.href)) }">{{ link.name }}</b>
            <small>{{ kindName(link.href) }}</small>
          </button>
          <n-button
            size="tiny"
            quaternary
            @click="renaming = { href: link.href, name: link.name }"
            >{{ $t('textEditor.links.rename') }}</n-button
          >
          <n-popconfirm @positive-click="change(() => removeLink(link.href))">
            <template #trigger>
              <n-button size="tiny" quaternary>{{ $t('textEditor.delete') }}</n-button>
            </template>
            {{ $t('textEditor.links.deleteAsk') }}
          </n-popconfirm>
        </template>
      </li>
    </ul>

    <h3>
      {{ $t('textEditor.links.add') }}
      <HelpHint :label="$t('help.controls')">{{ $t('textEditor.links.howTo') }}</HelpHint>
    </h3>
    <n-input
      v-model:value="pasted"
      type="textarea"
      size="small"
      :rows="3"
      :placeholder="$t('textEditor.links.paste')"
      :input-props="{ 'aria-label': $t('textEditor.links.paste') }"
    />
    <n-button size="small" class="start" :disabled="!pasted.trim()" @click="scanPasted">{{
      $t('textEditor.links.scan')
    }}</n-button>
    <form class="ask" @submit.prevent="readBio">
      <n-input
        v-model:value="who"
        size="small"
        :placeholder="$t('textEditor.who')"
        :input-props="{ 'aria-label': $t('textEditor.who') }"
      />
      <n-button size="small" attr-type="submit" :loading="busy" :disabled="!who.trim()">{{
        $t('textEditor.load')
      }}</n-button>
    </form>
    <p v-if="problem" class="problem" role="alert">{{ problem }}</p>

    <template v-if="found.length">
      <ul class="list">
        <li v-for="link in found" :key="link.href">
          <n-checkbox
            v-model:checked="link.on"
            :disabled="isSaved(link.href)"
            :aria-label="link.name"
          />
          <n-input
            v-model:value="link.name"
            size="small"
            :disabled="isSaved(link.href)"
            :input-props="{ 'aria-label': $t('textEditor.links.name') }"
          />
          <small :title="link.href">{{
            isSaved(link.href) ? $t('textEditor.links.already') : kindName(link.href)
          }}</small>
        </li>
      </ul>
      <n-button size="small" type="primary" class="start" :disabled="!chosen.length" @click="save">{{
        $t('textEditor.links.saveChosen', { count: chosen.length })
      }}</n-button>
    </template>
    <p class="fine">{{ $t('textEditor.links.local') }}</p>
  </div>
</template>

<script setup lang="ts">
import HelpHint from '@/shared/ui/HelpHint.vue';
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue';
import { useI18n } from 'vue-i18n';
import { IntelError } from '@/modules/intel';
import type { EveText } from '@/shared/eve-text/format';
import { linkColor, linkKind, linksIn, type EveLink } from '@/shared/eve-text/links';
import { cssColor } from '@/shared/eve-text/palette';
import { readMarkup } from '@/shared/eve-text/view';
import { canBuild } from '../domain/addresses';
import { findDescriptions } from '../domain/load';
import { addLinks, listLinks, removeLink, renameLink, type SavedLink } from '../domain/savedLinks';

/** 「我的链接」：点一下插入；从粘贴的文字或公开介绍里找出链接存下来 */
defineProps<{ selected: string }>();
const emit = defineEmits<{ insert: [link: EveLink] }>();
const { t } = useI18n();

const kindName = (href: string) => t(`textEditor.links.kind.${linkKind(href)}`);

const links = shallowRef(listLinks());
const isSaved = (href: string) => links.value.some((link) => link.href === href);
const problem = ref('');
function change(action: () => boolean) {
  problem.value = action() ? '' : t('textEditor.links.saveFailed');
  links.value = listLinks();
}
const onStorage = () => (links.value = listLinks());
onMounted(() => window.addEventListener('storage', onStorage));
onBeforeUnmount(() => window.removeEventListener('storage', onStorage));

const renaming = ref<{ href: string; name: string }>();
function rename() {
  const next = renaming.value;
  if (!next?.name.trim()) return;
  renaming.value = undefined;
  change(() => renameLink(next.href, next.name.trim()));
}

// ---------- 找链接 ----------

const pasted = ref('');
const who = ref('');
const busy = ref(false);
/** 这里就能生成的默认不勾 */
const found = ref<(SavedLink & { on: boolean })[]>([]);
const chosen = computed(() => found.value.filter(({ on, href }) => on && !isSaved(href)));

function scan(texts: EveText[]) {
  const unique = new Map(texts.flatMap(linksIn).map((link) => [link.href, link]));
  found.value = [...unique.values()]
    .filter(({ href }) => linkKind(href) !== 'web')
    .map(({ href, text }) => {
      const shown = text || kindName(href);
      return { href, text: shown, name: shown, on: !canBuild(href) };
    });
  problem.value = found.value.length ? '' : t('textEditor.links.scanNone');
}
const scanPasted = () => scan([readMarkup(pasted.value).text]);
async function readBio() {
  if (busy.value || !who.value.trim()) return;
  busy.value = true;
  found.value = [];
  try {
    scan((await findDescriptions(who.value)).map(({ parsed }) => parsed.text));
  } catch (error) {
    problem.value =
      error instanceof IntelError && error.kind === 'notFound'
        ? t('textEditor.notFound')
        : t('textEditor.loadFailed');
  } finally {
    busy.value = false;
  }
}
function save() {
  const added = chosen.value.map(({ href, text, name }) => ({
    href,
    text,
    name: name.trim() || text,
  }));
  change(() => addLinks(added));
}
</script>

<style scoped>
.saved {
  display: grid;
  gap: var(--s4);
  min-width: 0;
  padding-top: var(--s4);
}
.list {
  display: grid;
  gap: var(--s2);
  margin: 0;
  padding: 0;
  list-style: none;
}
.list li {
  display: flex;
  align-items: center;
  gap: var(--s3);
  min-width: 0;
}
.insert {
  flex: 1;
  display: grid;
  min-width: 0;
  padding: var(--s3);
  border: 1px solid var(--line);
  background: var(--panel-inset);
  color: var(--text);
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.insert:hover {
  background: var(--row-hover);
}
.insert b {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.list .n-input {
  flex: 1;
  min-width: 0;
}
small {
  color: var(--muted);
}
h3 {
  margin: var(--s4) 0 0;
  font-size: var(--t-md);
}
.ask {
  display: flex;
  gap: var(--s4);
}
.start {
  justify-self: start;
}
.fine,
.problem {
  margin: 0;
  color: var(--muted);
  font-size: var(--t-sm);
}
.problem {
  color: var(--danger);
}
</style>
