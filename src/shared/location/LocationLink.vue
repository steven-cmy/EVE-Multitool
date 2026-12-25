<template>
  <component
    :is="route ? RouterLink : 'span'"
    v-bind="route ? { to: route, ...(newTab ? { target: '_blank', rel: 'noopener' } : {}) } : {}"
    class="location-link"
    :class="{ 'is-link': route }"
    :title="title"
    @click.stop
    @contextmenu="onMenu"
    >{{ name }}</component
  >
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { RouterLink } from 'vue-router';
import { openLocationMenu, placeDestination, placeRoute } from './locationMenu';

/**
 * 全站统一的地点名：点开是星系内地图里的对应实体，右键可以设为游戏目的地。
 * 玩家建筑不在地图里，打开它所在的星系；连星系都不知道时只有右键菜单。
 */
const props = defineProps<{
  name: string;
  systemId?: number;
  /** NPC 空间站、玩家建筑或天体 */
  locationId?: number;
  newTab?: boolean;
}>();

const i18n = useI18n();
const route = computed(() => placeRoute(props));
const title = computed(() =>
  route.value ? `${props.name}\n${i18n.t('place.hint')}` : props.name,
);

const onMenu = (event: MouseEvent) => {
  if (!placeDestination(props)) return;
  event.preventDefault();
  event.stopPropagation();
  // 键盘上的菜单键没有鼠标坐标，放在名字下面
  const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
  const keyboard = event.clientX === 0 && event.clientY === 0;
  openLocationMenu({
    name: props.name,
    systemId: props.systemId,
    locationId: props.locationId,
    x: keyboard ? box.left : event.clientX,
    y: keyboard ? box.bottom : event.clientY,
  });
};
</script>

<style scoped>
.is-link {
  color: inherit;
  text-decoration: none;
}
.is-link:hover,
.is-link:focus-visible {
  text-decoration: underline;
}
</style>
