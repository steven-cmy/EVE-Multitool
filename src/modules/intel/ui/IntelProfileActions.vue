<script setup lang="ts">
import { ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { DeviceGamepad, ExternalLink } from '@vicons/tabler';
import { openInformationWindow, openWindowFailure, OpenWindowError } from '@/core/esi/openWindow';
import { SCOPE_OPEN_WINDOW } from '@/core/esi/scopes';
import { askAuth, useAuth, useAuthResume } from '@/core/sso/authPrompt';
import { useTokenStore } from '@/core/sso/TokenStore';
import type { EntityKind } from '../domain/stats';
import { zkillEntityLink } from './route';

/** 档案右上角的两个图标：在游戏里打开、去 zKillboard 查看 */
const props = defineProps<{ kind: EntityKind; id: number }>();

const { t } = useI18n();
const tokens = useTokenStore();

const busy = ref(false);
const message = ref('');
const { ensure } = useAuth();

const dismiss = () => (message.value = '');
// 换到别的档案时收起
watch(() => [props.kind, props.id], dismiss);

/** 缺授权时在标题栏请求，到这一步才申请多出来的权限 */
const open = async () => {
  message.value = '';
  const character = tokens.activeCharacter;
  const auth = {
    scopes: [SCOPE_OPEN_WINDOW],
    reason: t('intel.authReason'),
    resume: { action: 'open-info', payload: props.id },
  };
  if (!ensure(auth) || !character) return;
  busy.value = true;
  try {
    const token = await tokens.getValidAccessToken(character.id);
    if (!token) {
      askAuth({ ...auth, refused: true });
      return;
    }
    await openInformationWindow(token, props.id);
    message.value = t('intel.opened');
  } catch (err) {
    if (err instanceof OpenWindowError) {
      const failure = openWindowFailure(err.status);
      if (failure === 'auth') return askAuth({ ...auth, refused: true });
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
useAuthResume<number>('open-info', open, (id) => id === props.id);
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
    <!-- 结果放在弹窗里，不占标题栏的位置 -->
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
      <p class="intel-actions-note" role="status" @keydown.esc="dismiss">{{ message }}</p>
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
  max-width: min(320px, 80vw);
  margin: 0;
}
</style>
