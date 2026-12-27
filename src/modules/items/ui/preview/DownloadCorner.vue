<template>
  <DownloadProgress :batch="batch" auto />
</template>

<script setup lang="ts">
import { onBeforeUnmount } from 'vue';
import { Batch } from './downloads';
import DownloadProgress from './DownloadProgress.vue';

/** 模型文件的下载进度，放在画面角落；没有在下载时不占地方 */
const batch = new Batch();
batch.begin();
onBeforeUnmount(() => batch.end());
</script>
