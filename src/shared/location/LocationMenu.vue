<template>
  <n-dropdown
    trigger="manual"
    placement="bottom-start"
    size="small"
    :show="show"
    :x="at.x"
    :y="at.y"
    :options="options"
    @select="onSelect"
    @clickoutside="show = false"
  />
  <div v-if="message || needsLogin" class="place-toast" role="status" data-popup>
    <div class="place-toast-body">
      <p v-if="message">{{ message }}</p>
      <!-- 只有点了设置目的地而且缺授权时才请求写路点的权限 -->
      <template v-if="needsLogin">
        <p>{{ $t('waypoint.needScope') }}</p>
        <SSOLogin :scope="scope" :character="character?.id" size="small" />
      </template>
    </div>
    <n-button size="tiny" quaternary :aria-label="$t('outbound.cancel')" @click="dismiss">×</n-button>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';
import { copyText } from '@/shared/copyText';
import SSOLogin from '@/shared/ui/SSOLogin.vue';
import { useSendWaypoints } from '@/shared/waypoint/useSendWaypoints';
import {
  locationMenu,
  placeDestination,
  placeRoute,
  type LocationMenuRequest,
} from './locationMenu';

/** 地点名的右键菜单和发送结果，全站一份，挂在 App 里 */
const i18n = useI18n();
const router = useRouter();
const { needsLogin, message, scope, character, sending, send } = useSendWaypoints();

/** 结果显示多久；缺授权时一直留着，直到关掉 */
const TOAST_MS = 6000;

const show = ref(false);
const at = ref({ x: 0, y: 0 });
const place = shallowRef<LocationMenuRequest>();

const options = computed(() => [
  { key: 'title', label: place.value?.name ?? '', disabled: true },
  { key: 'line', type: 'divider' },
  { key: 'set', label: i18n.t('waypoint.setDestination') },
  { key: 'append', label: i18n.t('waypoint.appendOne') },
  { key: 'line-2', type: 'divider' },
  ...(place.value && placeRoute(place.value)
    ? [{ key: 'map', label: i18n.t('place.openMap') }]
    : []),
  { key: 'copy', label: i18n.t('place.copyName') },
]);

watch(locationMenu, async (request) => {
  if (!request) return;
  // 已经开着时先关掉，不然位置不更新
  show.value = false;
  await nextTick();
  place.value = request;
  at.value = { x: request.x, y: request.y };
  show.value = true;
});

const onSelect = (key: string) => {
  show.value = false;
  const target = place.value;
  if (!target) return;
  if (key === 'copy') void copyText(target.name);
  else if (key === 'map') void router.push(placeRoute(target)!);
  else {
    const destination = placeDestination(target);
    if (destination) {
      void send({
        targets: [destination.target],
        fallback: destination.fallback,
        append: key === 'append',
      });
    }
  }
};

const dismiss = () => {
  message.value = '';
  needsLogin.value = false;
};
let timer: ReturnType<typeof setTimeout> | undefined;
watch([message, sending, needsLogin], () => {
  clearTimeout(timer);
  if (message.value && !sending.value && !needsLogin.value) timer = setTimeout(dismiss, TOAST_MS);
});
// 去登录或换页面后不再留着
watch(() => router.currentRoute.value.path, dismiss);
onBeforeUnmount(() => clearTimeout(timer));
</script>

<style scoped>
.place-toast {
  position: fixed;
  bottom: var(--s6);
  left: 50%;
  z-index: 5000;
  display: flex;
  align-items: flex-start;
  gap: var(--s4);
  max-width: min(520px, 92vw);
  padding: var(--s4) var(--s5);
  border: 1px solid var(--line);
  background: var(--panel);
  box-shadow: 0 6px 24px rgb(0 0 0 / 50%);
  font-size: var(--t-sm);
  transform: translateX(-50%);
}
.place-toast p {
  margin: 0;
}
.place-toast-body {
  display: flex;
  flex-direction: column;
  gap: var(--s3);
}
</style>
