<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { characterPortraitUrl, useTokenStore } from '@/core/sso/TokenStore';
import { DEFAULT_SCOPES, SCOPE_CATALOG } from '@/core/esi/scopes';
import { authPrompt } from '@/core/sso/authPrompt';
import SSOLogin from '@/shared/ui/SSOLogin.vue';
import AuthPopdown from './AuthPopdown.vue';

const { t } = useI18n();
const tokens = useTokenStore();

const active = computed(() => tokens.activeCharacter);
const errorText = computed(() =>
  tokens.lastLoginError ? t(`sso.errors.${tokens.lastLoginError}`) : '',
);

const scopeLabel = (scope: string) => {
  const entry = SCOPE_CATALOG.find((item) => item.scope === scope);
  return entry ? t(entry.desc) : scope;
};
const missingScopes = (granted: string[]) =>
  SCOPE_CATALOG.filter((item) => !granted.includes(item.scope)).map((item) => item.scope);
</script>

<template>
  <div class="account" :class="{ 'is-asking': authPrompt }">
    <p v-if="errorText" class="account-error" role="alert">{{ errorText }}</p>
    <template v-if="!active">
      <SSOLogin size="small" class="account-login" />
      <n-popover trigger="click" placement="bottom-end" :width="320">
        <template #trigger>
          <button type="button" class="hint" :aria-label="t('sso.whatIsAsked')">?</button>
        </template>
        <div class="panel">
          <strong>{{ t('sso.whatIsAsked') }}</strong>
          <ul class="scopes">
            <li>{{ scopeLabel(DEFAULT_SCOPES[0]) }}</li>
          </ul>
          <p class="note">{{ t('sso.askedMore') }}</p>
          <p class="note">{{ t('sso.privacy') }}</p>
          <a
            class="link"
            href="https://developers.eveonline.com/authorized-apps"
            target="_blank"
            rel="noopener noreferrer"
          >
            {{ t('sso.manageApps') }}
          </a>
        </div>
      </n-popover>
    </template>
    <n-popover v-else trigger="click" placement="bottom-end" :width="340">
      <template #trigger>
        <button type="button" class="account-button" :aria-label="t('sso.account')">
          <img :src="characterPortraitUrl(active.id, 64)" alt="" class="portrait" />
          <span class="account-name">{{ active.name }}</span>
        </button>
      </template>
      <div class="panel">
        <ul class="chars">
          <li v-for="character in tokens.characters" :key="character.id" class="char">
            <img :src="characterPortraitUrl(character.id, 64)" alt="" class="portrait" />
            <div class="char-main">
              <button
                type="button"
                class="link"
                :disabled="character.needsLogin"
                @click="tokens.setActive(character.id)"
              >
                {{ character.name }}
              </button>
              <span v-if="character.id === tokens.activeId" class="badge">{{ t('sso.active') }}</span>
              <span v-if="character.needsLogin" class="badge warn">{{ t('sso.needsLogin') }}</span>
              <ul class="scopes">
                <li v-for="scope in character.scopes" :key="scope">{{ scopeLabel(scope) }}</li>
              </ul>
              <RouterLink
                v-if="character.needsLogin || missingScopes(character.scopes).length > 0"
                :to="{
                  name: 'sso-login',
                  query: {
                    character: character.id,
                    scope: character.needsLogin
                      ? character.scopes.join(' ')
                      : [...character.scopes, ...missingScopes(character.scopes)].join(' '),
                  },
                }"
                class="link"
              >
                {{ character.needsLogin ? t('sso.relogin') : t('sso.grantMore') }}
              </RouterLink>
            </div>
            <button type="button" class="link danger" @click="tokens.logout(character.id)">
              {{ t('sso.logout') }}
            </button>
          </li>
        </ul>
        <RouterLink :to="{ name: 'character' }" class="link">{{ t('character.title') }}</RouterLink>
        <div class="add"><SSOLogin size="small" :aria-label="t('sso.addCharacter')" /></div>
        <p class="note">{{ t('sso.privacy') }}</p>
        <a
          class="link"
          href="https://developers.eveonline.com/authorized-apps"
          target="_blank"
          rel="noopener noreferrer"
        >
          {{ t('sso.manageApps') }}
        </a>
      </div>
    </n-popover>
    <AuthPopdown v-if="authPrompt" :request="authPrompt" />
  </div>
</template>

<style scoped>
.account {
  position: relative;
  display: flex;
  align-items: center;
  gap: var(--s3);
}
/* 有授权请求时，账号按钮和弹层一起高亮 */
.is-asking > .account-login,
.is-asking > .account-button {
  border-radius: var(--radius);
  outline: 2px solid var(--accent);
  outline-offset: 3px;
  animation: asking 1.2s var(--ease) 3;
}
@keyframes asking {
  50% {
    outline-color: transparent;
  }
}
@media (prefers-reduced-motion: reduce) {
  .is-asking > .account-login,
  .is-asking > .account-button {
    animation: none;
  }
}
@media (max-width: 860px) {
  .account {
    position: static;
  }
}
.account-error {
  margin: 0;
  color: var(--danger, #e66);
  font-size: var(--t-sm);
}
.hint {
  width: 22px;
  height: 22px;
  border: 1px solid var(--line, #333);
  border-radius: 50%;
  background: transparent;
  color: inherit;
  cursor: pointer;
  font: inherit;
  font-size: var(--t-md);
}
.account-button {
  display: flex;
  align-items: center;
  gap: var(--s3);
  padding: 2px var(--s3) 2px 2px;
  border: 1px solid var(--line, #333);
  border-radius: var(--radius);
  background: transparent;
  color: inherit;
  cursor: pointer;
  font: inherit;
}
.portrait {
  width: 28px;
  height: 28px;
  border-radius: 50%;
}
.account-name {
  max-width: 10em;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: var(--t-sm);
}
.chars {
  margin: 0;
  padding: 0;
  list-style: none;
  display: grid;
  gap: var(--s4);
}
.char {
  display: flex;
  gap: var(--s3);
  align-items: flex-start;
}
.char-main {
  flex: 1;
  min-width: 0;
  display: grid;
  gap: 2px;
}
.scopes {
  margin: 0;
  padding-left: 1.1em;
  font-size: var(--t-md);
  opacity: 0.75;
}
.badge {
  font-size: var(--t-sm);
  opacity: 0.8;
}
.badge.warn {
  color: var(--danger, #e66);
}
.link {
  padding: 0;
  border: 0;
  background: none;
  color: inherit;
  text-decoration: underline;
  cursor: pointer;
  font: inherit;
  font-size: var(--t-md);
  text-align: left;
}
.link:disabled {
  opacity: 0.6;
  cursor: default;
  text-decoration: none;
}
.danger {
  color: var(--danger, #e66);
}
.add {
  margin-top: var(--s4);
}
.note {
  margin: var(--s4) 0 var(--s2);
  font-size: var(--t-md);
  opacity: 0.75;
}
</style>
