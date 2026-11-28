<template>
  <n-result status="404" :title="$t('notFound.title')" :description="$t('notFound.description')">
    <template #footer>
      <RouterLink :to="{ name: 'home' }">
        <n-button>{{ $t('notFound.backHome') }}</n-button>
      </RouterLink>
    </template>
  </n-result>
</template>
