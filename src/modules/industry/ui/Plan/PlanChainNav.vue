<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import { activityLocation } from '@/modules/industry/domain/activities';

/** 产业链面包屑：制造 › 计划，旁边给上下游工具的快捷跳转 */
const i18n = useI18n();
</script>

<template>
  <nav class="plan-chain" :aria-label="i18n.t('plan.chain.label')">
    <ol>
      <li><router-link :to="{ name: 'industry' }">{{ i18n.t('plan.chain.manufacturing') }}</router-link></li>
      <li aria-current="page">{{ i18n.t('plan.title') }}</li>
    </ol>
    <span class="plan-chain-links">
      <router-link :to="activityLocation('reaction')">{{ i18n.t('plan.chain.upstream') }}: {{ i18n.t('reaction.title') }}</router-link>
      <router-link :to="activityLocation('invention')">{{ i18n.t('plan.chain.upstream') }}: {{ i18n.t('invention.title') }}</router-link>
      <router-link :to="{ name: 'industry' }">{{ i18n.t('plan.chain.downstream') }}: {{ i18n.t('industry.title') }}</router-link>
    </span>
  </nav>
</template>

<style scoped>
.plan-chain {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--s2) var(--s4);
  font-size: var(--t-sm);
}
ol {
  display: flex;
  gap: var(--s2);
  margin: 0;
  padding: 0;
  list-style: none;
  color: var(--muted);
}
li + li::before {
  content: '›';
  margin-right: var(--s2);
}
li[aria-current] {
  color: var(--text);
  font-weight: 600;
}
.plan-chain-links {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s3);
}
a {
  color: var(--accent);
  text-decoration: none;
}
a:hover {
  text-decoration: underline;
}
</style>
