<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import type { CharDataKind } from '@/core/db/db';
import { KIND_SCOPE } from '@/core/esi/characterData';
import { characterPortraitUrl, useTokenStore } from '@/core/sso/TokenStore';
import { KINDS, useCharacterStore } from '@/modules/character/store/CharacterStore';
import SSOLogin from '@/shared/ui/SSOLogin.vue';
import EntityLink from '@/shared/entity/EntityLink.vue';

const { t, locale } = useI18n();
const tokens = useTokenStore();
const store = useCharacterStore();

const character = computed(() => tokens.activeCharacter);
/** 每秒刷新一次，用来倒计时“多久后可再次刷新” */
const now = ref(Date.now());
const timer = setInterval(() => (now.value = Date.now()), 1000);
onBeforeUnmount(() => clearInterval(timer));

watch(
  () => tokens.activeId,
  (id) => {
    if (id) void store.load(id);
  },
  { immediate: true },
);
onMounted(() => {
  if (tokens.activeId) void store.load(tokens.activeId);
});

const count = (kind: CharDataKind) => {
  const value = character.value ? store.data[character.value.id]?.[kind] : undefined;
  if (!value) return undefined;
  if (Array.isArray(value)) return value.length;
  return 'planets' in value ? value.planets.length : value.skills.length;
};

const info = (kind: CharDataKind) => store.statusOf(character.value!.id, kind);
const waitSeconds = (kind: CharDataKind) =>
  Math.ceil(store.waitMs(character.value!.id, kind, now.value) / 1000);
const updated = (kind: CharDataKind) => {
  const at = info(kind).updatedAt;
  return at ? new Date(at).toLocaleString(locale.value) : undefined;
};
const granted = (kind: CharDataKind) => character.value?.scopes.includes(KIND_SCOPE[kind]) ?? false;
const refresh = (kind: CharDataKind) => store.refresh(character.value!.id, kind);

const grantQuery = (kind: CharDataKind) => ({
  character: character.value!.id,
  scope: [...character.value!.scopes, KIND_SCOPE[kind]].join(' '),
  redirect: '/character',
});
const reloginQuery = () => ({
  character: character.value!.id,
  scope: character.value!.scopes.join(' '),
  redirect: '/character',
});
</script>

<template>
  <section class="character">
    <h1>{{ t('character.title') }}</h1>

    <div v-if="!character" class="empty">
      <p>{{ t('character.notLoggedIn') }}</p>
      <SSOLogin size="large" redirect="/character" />
    </div>

    <template v-else>
      <header class="who">
        <img :src="characterPortraitUrl(character.id, 128)" alt="" width="64" height="64" />
        <div>
          <strong><EntityLink kind="character" :id="character.id" :name="character.name" /></strong>
          <p class="hint">{{ t('character.hint') }}</p>
        </div>
      </header>

      <p v-if="character.needsLogin" class="error">
        {{ t('sso.needsLogin') }}
        <RouterLink :to="{ name: 'sso-login', query: reloginQuery() }">{{
          t('sso.relogin')
        }}</RouterLink>
      </p>

      <ul class="kinds">
        <li v-for="kind in KINDS" :key="kind" class="kind">
          <div class="kind-main">
            <strong>{{ t(`character.kinds.${kind}`) }}</strong>
            <span v-if="count(kind) !== undefined">
              {{ t('character.count', { count: count(kind)! }) }}
            </span>
            <span v-if="updated(kind)" class="hint">
              {{ t('character.updated', { time: updated(kind) }) }}
            </span>
            <span v-else class="hint">{{ t('character.never') }}</span>
            <p v-if="kind === 'assets'" class="hint">{{ t('character.assetsNote') }}</p>
            <p v-if="info(kind).error" class="error" role="alert">
              <template v-if="info(kind).error === 'rateLimited'">
                {{
                  t('character.errors.rateLimited', { seconds: info(kind).retryAfterSeconds ?? 60 })
                }}
              </template>
              <template v-else>{{ t(`character.errors.${info(kind).error}`) }}</template>
              <RouterLink
                v-if="info(kind).error === 'missingScope'"
                :to="{ name: 'sso-login', query: grantQuery(kind) }"
              >
                {{ t('character.grant') }}
              </RouterLink>
              <RouterLink
                v-else-if="info(kind).error === 'unauthorized'"
                :to="{ name: 'sso-login', query: reloginQuery() }"
              >
                {{ t('sso.relogin') }}
              </RouterLink>
            </p>
          </div>
          <div class="kind-actions">
            <RouterLink v-if="!granted(kind)" :to="{ name: 'sso-login', query: grantQuery(kind) }">
              {{ t('character.grant') }}
            </RouterLink>
            <n-button
              v-else
              size="small"
              :loading="info(kind).loading"
              :disabled="info(kind).loading || waitSeconds(kind) > 0"
              @click="refresh(kind)"
            >
              {{
                waitSeconds(kind) > 0
                  ? t('character.wait', { minutes: Math.ceil(waitSeconds(kind) / 60) })
                  : t('character.refresh')
              }}
            </n-button>
          </div>
        </li>
      </ul>
    </template>
  </section>
</template>

<style scoped>
.character {
  max-width: 760px;
  margin: 0 auto;
  display: grid;
  gap: var(--s5);
}
.who {
  display: flex;
  gap: var(--s4);
  align-items: center;
}
.who img {
  border-radius: 50%;
}
.hint {
  margin: 0;
  font-size: var(--t-sm);
  opacity: 0.7;
}
.error {
  margin: 0;
  color: var(--danger, #e66);
  font-size: var(--t-sm);
}
.error a {
  margin-left: var(--s3);
}
.kinds {
  margin: 0;
  padding: 0;
  list-style: none;
  display: grid;
  gap: var(--s3);
}
.kind {
  display: flex;
  justify-content: space-between;
  gap: var(--s4);
  padding: var(--s4);
  border: 1px solid var(--line, #333);
  border-radius: var(--radius);
}
.kind-main {
  display: grid;
  gap: 2px;
  min-width: 0;
}
</style>
