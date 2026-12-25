<template>
  <n-modal
    :show="pendingOutbound !== undefined"
    preset="card"
    :title="$t('outbound.title')"
    :style="{ width: 'min(520px, 94vw)' }"
    @update:show="(value: boolean) => value || close()"
  >
    <p class="outbound-text">{{ $t('outbound.text') }}</p>
    <p class="outbound-label">{{ $t('outbound.address') }}</p>
    <p class="outbound-url" data-test="outbound-url">
      {{ parts.before }}<strong>{{ parts.host }}</strong
      >{{ parts.after }}
    </p>
    <template #footer>
      <div class="outbound-actions">
        <n-button size="small" @click="close">{{ $t('outbound.cancel') }}</n-button>
        <n-button
          tag="a"
          type="warning"
          size="small"
          :href="pendingOutbound"
          target="_blank"
          rel="noopener noreferrer nofollow"
          @click="close"
        >
          {{ $t('outbound.open') }}
        </n-button>
      </div>
    </template>
  </n-modal>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { pendingOutbound } from './outbound';

/** 打开外部链接前的确认，全站一份，挂在 App 里；写出完整的真实网址，域名加粗 */
const parts = computed(() => {
  const href = pendingOutbound.value ?? '';
  const url = href ? new URL(href) : undefined;
  const host = url?.host ?? '';
  // `https://知名网站@真实网站/` 这种写法，真实域名在 @ 后面
  const at = href.indexOf(host, href.indexOf(url?.username || url?.password ? '@' : '//'));
  return { before: href.slice(0, at), host, after: href.slice(at + host.length) };
});

const close = () => {
  // 先让链接按原来的网址打开，再关弹窗
  setTimeout(() => (pendingOutbound.value = undefined));
};
</script>

<style scoped>
.outbound-text,
.outbound-label,
.outbound-url {
  margin: 0 0 var(--s4);
}
.outbound-label {
  margin-bottom: var(--s2);
  color: var(--muted);
  font-size: var(--t-sm);
}
.outbound-url {
  max-height: 30vh;
  padding: var(--s3) var(--s4);
  overflow: auto;
  border: 1px solid var(--line-soft);
  overflow-wrap: anywhere;
  user-select: text;
}
.outbound-actions {
  display: flex;
  justify-content: flex-end;
  gap: var(--s4);
}
</style>
