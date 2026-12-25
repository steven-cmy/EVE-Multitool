<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { DeviceGamepad, ExternalLink } from '@vicons/tabler';
import { openInformationWindow, openWindowFailure, OpenWindowError } from '@/core/esi/openWindow';
import { DEFAULT_SCOPES, SCOPE_OPEN_WINDOW } from '@/core/esi/scopes';
import { useTokenStore } from '@/core/sso/TokenStore';
import SSOLogin from '@/shared/ui/SSOLogin.vue';
import type { EntityKind } from '../domain/stats';
import { zkillEntityLink } from './route';

/** 档案右上角的两个图标：在游戏里打开、去 zKillboard 查看 */
const props = defineProps<{ kind: EntityKind; id: number }>();

const { t } = useI18n();
const tokens = useTokenStore();

const busy = ref(false);
const message = ref('');
const needsLogin = ref(false);
const scope = computed(() =>
  [...new Set([...(tokens.activeCharacter?.scopes ?? DEFAULT_SCOPES), SCOPE_OPEN_WINDOW])].join(
    ' ',
  ),
);

const dismiss = () => {
  message.value = '';
  needsLogin.value = false;
};
// 换到别的档案时收起
watch(() => [props.kind, props.id], dismiss);

/** 缺授权时只提示并给登录入口，到这一步才申请多出来的权限 */
const open = async () => {
  message.value = '';
  const character = tokens.activeCharacter;
  needsLogin.value = !character || !tokens.hasScope(character.id, SCOPE_OPEN_WINDOW);
  if (needsLogin.value || !character) {
    message.value = t('intel.openNeedScope');
    return;
  }
  busy.value = true;
  try {
    const token = await tokens.getValidAccessToken(character.id);
    if (!token) {
      needsLogin.value = true;
      message.value = t('intel.openNeedScope');
      return;
    }
    await openInformationWindow(token, props.id);
    message.value = t('intel.opened');
  } catch (err) {
    if (err instanceof OpenWindowError) {
      const failure = openWindowFailure(err.status);
      if (failure === 'auth') needsLogin.value = true;
      message.value = t(`intel.open.${failure}`, { status: err.status });
    } else {
      const text = (err as { message?: string }).message ?? String(err);
      message.value = (err as { __rateLimited?: boolean }).__rateLimited
        ? text
        : t('intel.open.network', { message: text });
    }
  } finally {
    busy.value = false;
  }
};
</script>

<template>
  <span class="intel-actions">
    <a
      class="intel-icon-button"
      :href="zkillEntityLink(kind, id)"
      target="_blank"
      rel="noopener noreferrer"
      :title="$t('intel.openZkill')"
      :aria-label="$t('intel.openZkill')"
    >
      <n-icon :component="ExternalLink" />
    </a>
    <!-- 结果和授权说明放在弹窗里，不占标题栏的位置 -->
    <n-popover trigger="manual" placement="bottom-end" :show="!!message" @clickoutside="dismiss">
      <template #trigger>
        <button
          type="button"
          class="intel-icon-button"
          :disabled="busy"
          :title="$t('intel.openInGame')"
          :aria-label="$t('intel.openInGame')"
          :aria-expanded="!!message"
          @click="message ? dismiss() : open()"
        >
          <n-icon :component="DeviceGamepad" />
        </button>
      </template>
      <div class="intel-actions-note" @keydown.esc="dismiss">
        <p role="status">{{ message }}</p>
        <SSOLogin
          v-if="needsLogin"
          :scope="scope"
          :character="tokens.activeCharacter?.id"
          size="small"
        />
      </div>
    </n-popover>
  </span>
</template>

<style scoped>
.intel-actions {
  margin-left: auto;
  display: inline-flex;
  align-items: center;
  flex: none;
  gap: var(--s3);
}
.intel-icon-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border: 1px solid var(--line);
  border-radius: var(--r2, 4px);
  background: transparent;
  color: inherit;
  cursor: pointer;
  font-size: 16px;
}
.intel-icon-button:hover:not(:disabled) {
  background: var(--hover, rgba(128, 128, 128, 0.15));
}
.intel-icon-button:disabled {
  opacity: 0.5;
  cursor: progress;
}
.intel-actions-note {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--s4);
  max-width: min(320px, 80vw);
}
.intel-actions-note p {
  margin: 0;
}
</style>
