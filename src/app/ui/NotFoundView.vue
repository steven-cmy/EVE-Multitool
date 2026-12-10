<template>
  <section class="panel">
    <div class="panel-body">
      <n-result
        status="404"
        :title="$t('notFound.title')"
        :description="$t('notFound.description')"
      >
        <template #icon>
          <span class="nf-code num" aria-hidden="true">404</span>
        </template>
        <template #footer>
          <RouterLink :to="{ name: 'home' }">
            <n-button>{{ $t('notFound.backHome') }}</n-button>
          </RouterLink>
        </template>
      </n-result>
    </div>
  </section>
</template>

<style scoped>
.nf-code {
  display: block;
  font-size: var(--t-display);
  font-weight: 700;
  letter-spacing: 0.18em;
  color: var(--accent);
  line-height: 1;
}
</style>
