<template>
  <div class="share">
    <template v-if="bridges">
      <n-checkbox v-model:checked="withBridges" size="small" data-test="share-bridges">{{
        $t('map.bridge.share')
      }}</n-checkbox>
      <p class="small" :role="withBridges ? 'alert' : undefined">
        {{
          $t(withBridges ? 'map.bridge.shareWarning' : 'map.bridge.shareNote', { count: bridges })
        }}
      </p>
    </template>
    <n-button size="small" :disabled="!link" data-test="share-route" @click="copy">{{
      $t(copied ? 'map.share.copied' : 'map.share.copy')
    }}</n-button>
    <p v-if="blocked" role="alert">{{ $t('map.share.blocked') }}</p>
    <input
      v-if="blocked"
      class="link"
      readonly
      :value="link"
      :aria-label="$t('map.share.copy')"
      @focus="($event.target as HTMLInputElement).select()"
    />
    <p class="muted small">
      {{ $t('map.share.short')
      }}<HelpHint :label="$t('help.about')">{{ $t('map.share.note') }}</HelpHint>
    </p>
  </div>
</template>

<script setup lang="ts">
import HelpHint from '@/shared/ui/HelpHint.vue';
import { ref, watch } from 'vue';
import { copyText } from '@/shared/copyText';

/** 复制分享链接；复制被浏览器拒绝时把链接显示出来 */
const props = defineProps<{
  link?: string;
  /** 路线走了几条跳桥 */
  bridges: number;
}>();
/** 把跳桥写进链接 */
const withBridges = defineModel<boolean>('withBridges', { required: true });
const copied = ref(false);
const blocked = ref(false);
watch(
  () => props.link,
  () => (copied.value = blocked.value = false),
);
const copy = async () => {
  copied.value = await copyText(props.link!);
  blocked.value = !copied.value;
};
</script>

<style scoped>
.share {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--s1);
}
p {
  margin: 0;
}
.link {
  width: 100%;
}
.small {
  font-size: var(--t-sm);
}
.muted {
  color: var(--muted);
}
</style>
