<template>
  <section
    ref="panel"
    class="auth-pop"
    role="dialog"
    aria-labelledby="auth-pop-title"
    tabindex="-1"
  >
    <header>
      <strong id="auth-pop-title">{{ t(`auth.title.${state}`, { name }) }}</strong>
      <button type="button" class="close" :aria-label="t('auth.close')" @click="closeAuth">
        ×
      </button>
    </header>
    <p class="reason">{{ request.reason }}</p>
    <p>{{ t(`auth.body.${state}`, { name }) }}</p>
    <div>
      <span class="label">{{ t('auth.scopes') }}</span>
      <ul>
        <li v-for="scope in listed" :key="scope">{{ scopeLabel(scope) }}</li>
      </ul>
    </div>
    <SSOLogin
      size="large"
      :scope="wanted.join(' ')"
      :character="character?.id"
      :redirect="request.redirect"
      @click="rememberResume(request.resume)"
    />
    <p class="note">{{ t(character ? 'auth.backKeep' : 'auth.back') }}</p>
  </section>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, useTemplateRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute } from 'vue-router';
import { DEFAULT_SCOPES, SCOPE_CATALOG } from '@/core/esi/scopes';
import { closeAuth, rememberResume, useAuth, type AuthRequest } from '@/core/sso/authPrompt';
import SSOLogin from '@/shared/ui/SSOLogin.vue';

/** 标题栏账号按钮下的授权说明，全站的授权请求都在这里显示 */
const props = defineProps<{ request: AuthRequest }>();
const { t } = useI18n();
const route = useRoute();
const { characterOf, need } = useAuth();

const character = computed(() => characterOf(props.request.characterId));
const name = computed(() => character.value?.name ?? '');
const state = computed(() => need(props.request.scopes, props.request.characterId) ?? 'expired');
/** 实际申请的：原有的权限一并带上，不然授权后会丢 */
const wanted = computed(() => [
  ...new Set([...(character.value?.scopes ?? DEFAULT_SCOPES), ...props.request.scopes]),
]);
const listed = computed(() => {
  if (!character.value) return wanted.value;
  const missing = props.request.scopes.filter((scope) => !character.value!.scopes.includes(scope));
  return missing.length ? missing : props.request.scopes;
});
const scopeLabel = (scope: string) =>
  t(SCOPE_CATALOG.find((item) => item.scope === scope)?.desc ?? scope);

const panel = useTemplateRef('panel');
let before: Element | null = null;
const inHeader = (target: EventTarget | null) =>
  target instanceof Node && !!panel.value?.closest('.topbar, .account')?.contains(target);
const onPointerDown = (event: PointerEvent) => {
  if (!panel.value?.contains(event.target as Node)) closeAuth();
};
const onKeydown = (event: KeyboardEvent) => {
  if (event.key !== 'Escape') return;
  // 只收起这里，不连带关掉下面的弹窗
  event.stopPropagation();
  closeAuth();
};
// 从弹窗里触发时，弹窗会把焦点拉回自己里面；在 window 上先拦住，键盘才能用到这里的按钮
const onFocus = (event: FocusEvent) => {
  if (inHeader(event.target)) event.stopPropagation();
};
onMounted(() => {
  before = document.activeElement;
  window.addEventListener('pointerdown', onPointerDown, true);
  window.addEventListener('keydown', onKeydown, true);
  window.addEventListener('focus', onFocus, true);
});
watch(
  () => props.request,
  async () => {
    await nextTick();
    panel.value?.focus({ preventScroll: true });
  },
  { immediate: true, flush: 'post' },
);
watch(() => route.path, closeAuth);
// 从别的地方登录好了（例如另一个标签页）就不用再提示
watch(
  () => need(props.request.scopes, props.request.characterId),
  (value) => {
    if (!value && !props.request.refused) closeAuth();
  },
);
onBeforeUnmount(() => {
  window.removeEventListener('pointerdown', onPointerDown, true);
  window.removeEventListener('keydown', onKeydown, true);
  window.removeEventListener('focus', onFocus, true);
  if (inHeader(document.activeElement) && before instanceof HTMLElement) {
    before.focus({ preventScroll: true });
  }
});
</script>

<style scoped>
.auth-pop {
  position: absolute;
  top: calc(100% + var(--s4));
  right: 0;
  z-index: 1;
  display: grid;
  gap: var(--s4);
  width: 340px;
  max-height: calc(100dvh - 6rem);
  overflow-y: auto;
  padding: var(--s5) var(--s6);
  background: var(--overlay);
  border: 1px solid var(--accent);
  border-radius: var(--radius);
  box-shadow:
    0 0 0 3px var(--accent-soft),
    0 16px 36px rgba(0, 0, 0, 0.6);
  font-size: var(--t-md);
}
.auth-pop:focus {
  outline: none;
}
header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--s4);
  font-size: var(--t-lg);
}
.close {
  flex: none;
  min-width: 28px;
  min-height: 28px;
  margin: calc(-1 * var(--s2)) calc(-1 * var(--s3)) 0 0;
  border: 0;
  background: none;
  color: var(--muted);
  font: inherit;
  font-size: 1.4em;
  line-height: 1;
  cursor: pointer;
}
.close:hover {
  color: var(--text);
}
.reason {
  color: var(--text);
}
.label,
.note {
  color: var(--muted);
  font-size: var(--t-sm);
}
ul {
  margin: var(--s1) 0 0;
  padding-left: 1.2em;
}
/* 顶栏给图片定了小尺寸，这里用官方原大小；先占好位置，图片没加载时弹层不跳动、按钮也点得到 */
.auth-pop :deep(img) {
  width: 270px;
  height: 45px;
  max-width: 100%;
  object-fit: contain;
  object-position: left;
}

/* 窄屏相对整个顶栏定位，占满一行 */
@media (max-width: 860px) {
  .auth-pop {
    top: calc(100% + var(--s2));
    left: var(--s4);
    right: var(--s4);
    width: auto;
  }
}
</style>
