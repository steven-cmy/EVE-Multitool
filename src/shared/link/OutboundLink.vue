<template>
  <a
    :href="href"
    :title="href"
    target="_blank"
    rel="noopener noreferrer nofollow"
    class="outbound-link"
    @click.prevent.stop="askOutbound(href)"
    @auxclick="onAux"
    ><slot>{{ href }}</slot></a
  >
</template>

<script setup lang="ts">
import { askOutbound } from './outbound';

/** 玩家写的外部链接：点开前先弹窗确认；`href` 要先经过 `outboundHref` */
const props = defineProps<{ href: string }>();

/** 中键也走弹窗；右键留给浏览器菜单 */
const onAux = (event: MouseEvent) => {
  if (event.button !== 1) return;
  event.preventDefault();
  askOutbound(props.href);
};
</script>

<style scoped>
.outbound-link {
  text-decoration: underline;
  overflow-wrap: anywhere;
}
</style>
