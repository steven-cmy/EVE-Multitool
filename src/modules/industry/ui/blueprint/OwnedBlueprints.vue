<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import SSOLogin from '@/shared/ui/SSOLogin.vue';
import TypeLabel from '@/shared/type/TypeLabel.vue';
import { isOriginal } from '@/modules/industry/domain/plan/library';
import { useBlueprintTable } from '@/modules/industry/store/useBlueprintTable';
import { useOwnedBlueprints } from '@/modules/industry/store/useBlueprintSetup';
import type { BlueprintActivity } from '@/core/sde/types';
import type { EsiBlueprintRow } from '@/core/esi/characterData';
import './blueprint.css';

/**
 * “我的蓝图”：登录后读 ESI 角色蓝图（esi-characters.read_blueprints.v1，增量授权），
 * 按当前工具需要的活动过滤，点一行把该蓝图（连同 ME / TE / 流程数）带进工具。未登录时工具仍可手填。
 */
const props = defineProps<{
  /** 只列有这个活动的蓝图 */
  activity: BlueprintActivity;
  nameOf: (typeID: number) => string;
  /** 授权后回到哪个页面 */
  redirect: string;
}>();
const emit = defineEmits<{ pick: [row: EsiBlueprintRow] }>();

const i18n = useI18n();
const owned = useOwnedBlueprints();
const { has } = useBlueprintTable();
const filter = ref('');
const now = ref(Date.now());
const timer = setInterval(() => (now.value = Date.now()), 30_000);
onBeforeUnmount(() => clearInterval(timer));

const waitSeconds = computed(() => Math.ceil(owned.waitMs(now.value) / 1000));
const LIMIT = 200;
/** 拷贝不能再拷贝，也不能研究 */
const ORIGINAL_ONLY: BlueprintActivity[] = ['copying', 'research_material', 'research_time'];
const rows = computed(() => {
  const text = filter.value.trim().toLowerCase();
  return owned.rows.value
    .filter((row) => has(row.type_id, props.activity) && (!ORIGINAL_ONLY.includes(props.activity) || isOriginal(row)))
    .filter((row) => !text || props.nameOf(row.type_id).toLowerCase().includes(text))
    .sort((a, b) => props.nameOf(a.type_id).localeCompare(props.nameOf(b.type_id)));
});
const updated = computed(() =>
  owned.status.value?.updatedAt ? new Date(owned.status.value.updatedAt).toLocaleString(i18n.locale.value) : undefined,
);
</script>

<template>
  <section class="bp-card">
    <div v-if="!owned.character.value" class="bp-row">
      <p class="bp-note">{{ $t('blueprint.owned.login') }}</p>
      <SSOLogin size="small" :redirect="redirect" />
    </div>
    <template v-else>
      <p v-if="!owned.granted.value" class="bp-note">
        {{ $t('blueprint.owned.needScope') }}
        <router-link :to="{ name: 'sso-login', query: owned.grantQuery(redirect) }">{{ $t('character.grant') }}</router-link>
      </p>
      <template v-else>
        <div class="bp-row">
          <n-button size="small" type="primary" :loading="owned.status.value?.loading" :disabled="waitSeconds > 0" @click="owned.refresh">
            {{ waitSeconds > 0 ? $t('pi.colonies.wait', { seconds: waitSeconds }) : $t('blueprint.owned.refresh') }}
          </n-button>
          <n-input v-model:value="filter" size="small" clearable :placeholder="$t('blueprint.owned.filter')" style="max-width: 240px" />
          <span class="bp-note">{{ updated ? $t('character.updated', { time: updated }) : $t('character.never') }}</span>
        </div>
        <p v-if="owned.status.value?.error" class="bp-note bp-warn" role="alert">
          <template v-if="owned.status.value.error === 'rateLimited'">
            {{ $t('character.errors.rateLimited', { seconds: owned.status.value.retryAfterSeconds ?? 60 }) }}
          </template>
          <template v-else>{{ $t(`character.errors.${owned.status.value.error}`) }}</template>
        </p>
        <p v-else-if="updated && rows.length === 0" class="bp-note">{{ $t('blueprint.owned.none') }}</p>
        <div v-if="rows.length" class="bp-table-wrap">
          <table class="bp-table">
            <thead>
              <tr>
                <th>{{ $t('blueprint.owned.blueprint') }}</th>
                <th>{{ $t('blueprint.owned.kind') }}</th>
                <th class="num">ME</th>
                <th class="num">TE</th>
                <th class="num">{{ $t('blueprint.owned.runs') }}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in rows.slice(0, LIMIT)" :key="row.item_id">
                <td><TypeLabel :type-id="row.type_id" :name="nameOf(row.type_id)" :variation="isOriginal(row) ? 'bp' : 'bpc'" /></td>
                <td>
                  {{ isOriginal(row) ? $t('blueprint.owned.bpo') : $t('blueprint.owned.bpc') }}
                  <small v-if="activity === 'invention' && isOriginal(row)" class="bp-note">{{ $t('blueprint.owned.copyFirst') }}</small>
                </td>
                <td class="num">{{ row.material_efficiency }}</td>
                <td class="num">{{ row.time_efficiency }}</td>
                <td class="num">{{ isOriginal(row) ? '∞' : row.runs }}</td>
                <td>
                  <n-button size="tiny" @click="emit('pick', row)">{{ $t('blueprint.owned.use') }}</n-button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p v-if="rows.length > LIMIT" class="bp-note">{{ $t('blueprint.owned.more', { count: rows.length - LIMIT }) }}</p>
      </template>
    </template>
  </section>
</template>
