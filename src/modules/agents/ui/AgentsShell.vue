<template>
  <section class="panel">
    <header class="panel-head">
      <h1>{{ $t('agents.title') }}</h1>
      <nav class="agents-nav" :aria-label="$t('agents.title')">
        <router-link :to="{ name: 'agents' }" :class="{ active: section === 'search' }">{{
          $t('agents.tab.search')
        }}</router-link>
        <router-link :to="{ name: 'agents-epic' }" :class="{ active: section === 'epic' }">{{
          $t('agents.tab.epic')
        }}</router-link>
      </nav>
    </header>
    <div class="panel-body agents-body">
      <n-alert v-if="error" type="error" :title="$t('agents.failed')">
        <p>{{ error }}</p>
        <n-button size="small" @click="emit('retry')">{{ $t('agents.retry') }}</n-button>
      </n-alert>
      <n-skeleton v-else-if="loading" text :repeat="6" />
      <slot v-else />
      <p class="agents-source muted">
        {{ $t('agents.sourceShort') }}
        <HelpHint :label="$t('help.about')">{{ $t('agents.source') }}</HelpHint>
      </p>
    </div>
  </section>
</template>

<script setup lang="ts">
import HelpHint from '@/shared/ui/HelpHint.vue';
defineProps<{ section: 'search' | 'epic'; loading: boolean; error?: string }>();
const emit = defineEmits<{ retry: [] }>();
</script>

<style scoped>
.agents-nav {
  display: flex;
  gap: var(--s4);
  margin-left: auto;
}
.agents-nav a {
  padding: var(--s2) var(--s4);
  color: var(--text-soft);
  text-decoration: none;
  border-bottom: 2px solid transparent;
}
.agents-nav a.active {
  color: var(--accent);
  border-bottom-color: var(--accent);
}
.agents-body {
  display: flex;
  flex-direction: column;
  gap: var(--s6);
}
.agents-source {
  margin: 0;
  font-size: var(--t-sm);
}
</style>
