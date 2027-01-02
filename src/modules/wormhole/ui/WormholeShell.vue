<template>
  <section class="panel">
    <header class="panel-head">
      <span class="panel-kicker">{{ $t('wormhole.kicker') }}</span>
      <h1>{{ $t('wormhole.title') }}</h1>
      <nav class="wh-nav" :aria-label="$t('wormhole.title')">
        <router-link :to="{ name: 'wormhole' }" :class="{ active: section === 'systems' }">{{
          $t('wormhole.nav.systems')
        }}</router-link>
        <router-link :to="{ name: 'wormhole-types' }" :class="{ active: section === 'types' }">{{
          $t('wormhole.nav.types')
        }}</router-link>
        <router-link
          :to="{ name: 'wormhole-identify' }"
          :class="{ active: section === 'identify' }"
          >{{ $t('wormhole.nav.identify') }}</router-link
        >
      </nav>
    </header>
    <div class="panel-body wh-body">
      <n-alert v-if="error" type="error" :title="$t('wormhole.failed')">
        <p>{{ error }}</p>
        <n-button size="small" @click="emit('retry')">{{ $t('wormhole.retry') }}</n-button>
      </n-alert>
      <n-skeleton v-else-if="loading" text :repeat="6" />
      <slot v-else />
    </div>
  </section>
</template>

<script setup lang="ts">
defineProps<{ section: 'systems' | 'types' | 'identify'; loading: boolean; error?: string }>();
const emit = defineEmits<{ retry: [] }>();
</script>

<style scoped>
.wh-nav {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s4);
  margin-left: auto;
}
.wh-nav a {
  padding: var(--s2) var(--s4);
  color: var(--text-soft);
  text-decoration: none;
  border-bottom: 2px solid transparent;
}
.wh-nav a.active {
  color: var(--accent);
  border-bottom-color: var(--accent);
}
.wh-body {
  display: flex;
  flex-direction: column;
  gap: var(--s6);
}
</style>
