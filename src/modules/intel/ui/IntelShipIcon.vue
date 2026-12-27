<script setup lang="ts">
import TypeImage from '@/shared/type/TypeImage.vue';

/** 击杀列表里的舰船图标，点开是物品浏览；旁边的名字有同一个链接，键盘和读屏跳过图标 */
defineProps<{ typeId: number }>();
</script>

<template>
  <router-link
    v-if="typeId > 0"
    :to="{ name: 'types-showinfo', params: { typeid: typeId } }"
    class="intel-ship-icon"
    tabindex="-1"
    aria-hidden="true"
  >
    <TypeImage :typeid="typeId" class="intel-ship" />
  </router-link>
  <TypeImage v-else :typeid="typeId" class="intel-ship" />
</template>

<style scoped>
.intel-ship-icon {
  flex: none;
  line-height: 0;
}
</style>
