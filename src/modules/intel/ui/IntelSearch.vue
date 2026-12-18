<script setup lang="ts">
import { ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { IntelError, resolveEntity, type EntityRef } from '../domain/api';
import { intelRoute } from './route';

/** 页面顶部的查询框：角色、军团、联盟名或 ID */
defineProps<{ failed?: boolean; hint?: boolean }>();

const route = useRoute();
const router = useRouter();
const input = ref('');
const searching = ref(false);
const error = ref<'notFound' | 'request'>();
/** 同一个名字对上多类实体时让用户选 */
const matches = ref<EntityRef[]>([]);

watch(
  () => route.path,
  () => {
    error.value = undefined;
    matches.value = [];
  },
);

const search = async () => {
  if (!input.value.trim() || searching.value) return;
  searching.value = true;
  error.value = undefined;
  matches.value = [];
  try {
    const found = await resolveEntity(input.value);
    if (found.length === 1) await router.push(intelRoute(found[0]!.kind, found[0]!.id));
    else matches.value = found;
  } catch (failure) {
    error.value = failure instanceof IntelError ? failure.kind : 'request';
  } finally {
    searching.value = false;
  }
};
</script>

<template>
  <section class="panel intel-wide">
    <header class="panel-head">
      <span class="panel-kicker">{{ $t('intel.kicker') }}</span>
      <h1>{{ $t('intel.title') }}</h1>
    </header>
    <div class="panel-body">
      <form class="intel-search" @submit.prevent="search">
        <n-input v-model:value="input" :placeholder="$t('intel.placeholder')" clearable />
        <n-button attr-type="submit" type="primary" :loading="searching">
          {{ $t('intel.search') }}
        </n-button>
      </form>
      <p v-if="matches.length" class="intel-line intel-wrap">
        {{ $t('intel.pickKind') }}
        <router-link
          v-for="match in matches"
          :key="match.kind"
          :to="intelRoute(match.kind, match.id)"
        >
          {{ $t(`intel.${match.kind}s`) }}
        </router-link>
      </p>
      <p v-else-if="error || failed" class="intel-muted">
        {{ $t(error === 'request' ? 'intel.loadFailed' : 'intel.notFound') }}
      </p>
      <p v-else-if="hint" class="intel-muted">{{ $t('intel.hint') }}</p>
    </div>
  </section>
</template>
