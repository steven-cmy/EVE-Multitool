<template>
  <n-modal
    :show="show"
    preset="card"
    :title="i18n.t('fitting.character.title')"
    class="fw-modal"
    @update:show="(value: boolean) => emit('update:show', value)"
  >
    <div class="ef">
      <template v-if="tokens.characters.length === 0">
        <p class="ef-note">{{ i18n.t('fitting.character.login') }}</p>
        <SSOLogin size="small" :scope="[...DEFAULT_SCOPES, SCOPE_FITTINGS_READ].join(' ')" />
      </template>

      <template v-else>
        <n-select
          v-model:value="characterId"
          size="small"
          :options="characterOptions"
          :disabled="busy"
        />

        <p v-if="character?.needsLogin" class="ef-warn">
          {{ i18n.t('fitting.character.needsLogin') }}
          <RouterLink :to="grant([])">{{ i18n.t('sso.relogin') }}</RouterLink>
        </p>

        <template v-else-if="character">
          <section class="ef-block">
            <h4>{{ i18n.t('fitting.character.saveTitle') }}</h4>
            <p v-if="!fit" class="ef-note">{{ i18n.t('fitting.character.noFit') }}</p>
            <p v-else-if="!canWrite" class="ef-note">
              {{ i18n.t('fitting.character.needWrite') }}
              <RouterLink class="ef-grant-write" :to="grant([SCOPE_FITTINGS_READ, SCOPE_FITTINGS_WRITE])">{{
                i18n.t('character.grant')
              }}</RouterLink>
            </p>
            <template v-else>
              <n-input
                v-model:value="saveName"
                size="small"
                :disabled="busy"
                :placeholder="i18n.t('fitting.character.name')"
              />
              <p class="ef-note">{{ i18n.t('fitting.character.content') }}</p>
              <p v-if="mutated > 0" class="ef-warn">
                {{ i18n.t('fitting.character.mutated', { count: mutated }) }}
              </p>
              <div v-if="confirming === 'overwrite' && target" class="ef-confirm">
                <span>{{ i18n.t('fitting.character.confirmOverwrite', { name: target.name }) }}</span>
                <div class="ef-actions">
                  <n-button
                    class="ef-overwrite-confirm"
                    size="small"
                    type="warning"
                    :loading="busy"
                    @click="save(target)"
                    >{{ i18n.t('fitting.character.confirm') }}</n-button
                  >
                  <n-button size="small" :disabled="busy" @click="confirming = undefined">{{
                    i18n.t('fitting.character.cancel')
                  }}</n-button>
                </div>
              </div>
              <div v-else class="ef-actions">
                <n-button
                  class="ef-save-new"
                  size="small"
                  type="primary"
                  :loading="busy"
                  @click="save()"
                  >{{ i18n.t('fitting.character.saveNew') }}</n-button
                >
                <n-button
                  v-if="target"
                  class="ef-overwrite"
                  size="small"
                  :disabled="busy"
                  @click="confirming = 'overwrite'"
                  >{{ i18n.t('fitting.character.overwrite', { name: target.name }) }}</n-button
                >
              </div>
            </template>
          </section>

          <p v-if="message" class="ef-message" :class="`is-${message.kind}`" role="status">
            {{ message.text }}
          </p>

          <section class="ef-block">
            <p v-if="!canRead" class="ef-note">
              {{ i18n.t('fitting.character.needRead') }}
              <RouterLink class="ef-grant-read" :to="grant([SCOPE_FITTINGS_READ])">{{
                i18n.t('character.grant')
              }}</RouterLink>
            </p>
            <template v-else>
              <div class="ef-head">
                <h4>{{ i18n.t('fitting.character.list', { count: list?.length ?? '…' }) }}</h4>
                <n-button size="tiny" :loading="loading" :disabled="busy" @click="load">{{
                  i18n.t('fitting.character.refresh')
                }}</n-button>
              </div>
              <n-input
                v-model:value="query"
                size="small"
                clearable
                :placeholder="i18n.t('fitting.character.search')"
              />
              <p v-if="list && rows.length === 0" class="ef-note">
                {{ i18n.t('fitting.character.empty') }}
              </p>
              <ul class="ef-list">
                <li v-for="row in rows" :key="row.fitting.fitting_id" class="ef-row">
                  <TypeImage class="ef-icon" :typeid="row.fitting.ship_type_id" />
                  <span class="ef-name">
                    <b>{{ row.fitting.name }}</b>
                    <TypeLabel
                      :type-id="row.fitting.ship_type_id"
                      :name="row.ship"
                      :icon="false"
                      new-tab
                    />
                  </span>
                  <n-button
                    class="ef-open"
                    size="tiny"
                    :disabled="busy"
                    @click="open(row.fitting)"
                    >{{ i18n.t('fitting.character.open') }}</n-button
                  >
                  <n-button
                    v-if="canWrite"
                    class="ef-remove"
                    size="tiny"
                    :disabled="busy"
                    @click="confirming = row.fitting.fitting_id"
                    >{{ i18n.t('fitting.character.remove') }}</n-button
                  >
                  <div v-if="confirming === row.fitting.fitting_id" class="ef-confirm">
                    <span>{{
                      i18n.t('fitting.character.confirmRemove', { name: row.fitting.name })
                    }}</span>
                    <div class="ef-actions">
                      <n-button
                        class="ef-remove-confirm"
                        size="tiny"
                        type="error"
                        :loading="busy"
                        @click="remove(row.fitting)"
                        >{{ i18n.t('fitting.character.remove') }}</n-button
                      >
                      <n-button size="tiny" :disabled="busy" @click="confirming = undefined">{{
                        i18n.t('fitting.character.cancel')
                      }}</n-button>
                    </div>
                  </div>
                </li>
              </ul>
              <p class="ef-note">{{ i18n.t('fitting.character.cacheNote') }}</p>
            </template>
          </section>
        </template>
      </template>
      <p class="ef-note">{{ i18n.t('fitting.character.corpNote') }}</p>
    </div>
  </n-modal>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { RouterLink } from 'vue-router';
import type { Fit } from '@eveshipfit/dogma-engine';
import { isEsiRequestError } from '@/core/esi/authed';
import {
  FITTING_LIMITS,
  createFitting,
  deleteFitting,
  isUnknownOutcome,
  listFittings,
  replaceFitting,
  type EsiFitting,
} from '@/core/esi/fittings';
import { DEFAULT_SCOPES, SCOPE_FITTINGS_READ, SCOPE_FITTINGS_WRITE } from '@/core/esi/scopes';
import { useTokenStore } from '@/core/sso/TokenStore';
import { buildEsiFitting, esiFittingProblem, mutatedCount } from '@/modules/fitting/domain/esiFitting';
import { loadExportDetails } from '@/modules/fitting/ui/loadExportDetails';
import type { EsiFitLink } from '@/modules/fitting/ui/useFitBase';
import TypeImage from '@/shared/type/TypeImage.vue';
import TypeLabel from '@/shared/type/TypeLabel.vue';
import SSOLogin from '@/shared/ui/SSOLogin.vue';

/** 角色保存在游戏里的装配：列出、打开、删除，以及把当前装配存过去。覆盖和删除都要再确认一次。 */

const props = defineProps<{
  show: boolean;
  /** 当前装配；还没选舰船时为空 */
  fit?: Fit;
  name: string;
  tabId?: string;
  /** 当前标签页对应的游戏内装配，有才能覆盖 */
  link?: EsiFitLink;
  typeName: (typeID: number) => string;
  openFitting: (fitting: EsiFitting, characterId: number) => Promise<boolean>;
}>();
const emit = defineEmits<{
  'update:show': [value: boolean];
  saved: [tabId: string | undefined, link: EsiFitLink];
  removed: [characterId: number, fitting: EsiFitting];
}>();

const i18n = useI18n();
const tokens = useTokenStore();

const characterId = ref<number | null>(null);
const saveName = ref('');
const query = ref('');
const busy = ref(false);
const loading = ref(false);
/** 等待确认的操作：覆盖，或要删除的装配编号 */
const confirming = ref<'overwrite' | number>();
const message = ref<{ kind: 'ok' | 'error'; text: string }>();
const lists = ref<Record<number, EsiFitting[]>>({});

const characterOptions = computed(() =>
  tokens.characters.map((entry) => ({ value: entry.id, label: entry.name })),
);
const character = computed(() => tokens.characters.find((entry) => entry.id === characterId.value));
const canRead = computed(() => character.value?.scopes.includes(SCOPE_FITTINGS_READ) ?? false);
const canWrite = computed(() => character.value?.scopes.includes(SCOPE_FITTINGS_WRITE) ?? false);
const list = computed(() => (character.value ? lists.value[character.value.id] : undefined));
/** 可以覆盖的装配：当前标签页就是从这个角色打开或保存过去的 */
const target = computed(() =>
  props.link && props.link.characterId === characterId.value ? props.link : undefined,
);
const mutated = computed(() => (props.fit ? mutatedCount(props.fit) : 0));

const rows = computed(() => {
  const wanted = query.value.trim().toLowerCase();
  return (list.value ?? [])
    .map((fitting) => ({ fitting, ship: props.typeName(fitting.ship_type_id) }))
    .filter(
      (row) =>
        !wanted ||
        row.fitting.name.toLowerCase().includes(wanted) ||
        row.ship.toLowerCase().includes(wanted),
    )
    .sort(
      (a, b) => a.ship.localeCompare(b.ship) || a.fitting.name.localeCompare(b.fitting.name),
    );
});

/** 追加授权（已有的权限一并带上）；授权后回到装配工具 */
const grant = (scopes: string[]) => ({
  name: 'sso-login',
  query: {
    character: character.value?.id,
    scope: [...new Set([...(character.value?.scopes ?? []), ...scopes])].join(' '),
    redirect: '/fitting',
  },
});

const errorText = (error: unknown): string => {
  if (isEsiRequestError(error)) {
    if (error.kind === 'unauthorized' || error.kind === 'missingScope') {
      return i18n.t(`fitting.character.error.${error.kind}`);
    }
    if (error.kind === 'rateLimited') {
      return i18n.t('fitting.character.error.rateLimited', {
        seconds: error.retryAfterSeconds ?? 60,
      });
    }
  }
  return i18n.t('fitting.character.error.other', {
    message: error instanceof Error ? error.message : String(error),
  });
};
const fail = (text: string) => (message.value = { kind: 'error', text });

/** ESI 的缓存没过期时直接用本机缓存，不会多发请求 */
const load = async () => {
  const id = characterId.value;
  if (!id || !canRead.value || character.value?.needsLogin) {
    return;
  }
  loading.value = true;
  try {
    const result = await listFittings(id);
    lists.value[id] = result;
  } catch (error) {
    if (id === characterId.value) {
      fail(errorText(error));
    }
  } finally {
    loading.value = false;
  }
};

/** 写入后直接改列表：ESI 的列表要到缓存过期才更新 */
const patchList = (id: number, removedId?: number, added?: EsiFitting) => {
  const current = lists.value[id];
  if (current) {
    lists.value[id] = [
      ...current.filter((entry) => entry.fitting_id !== removedId),
      ...(added ? [added] : []),
    ];
  }
};

const save = async (replace?: EsiFitLink) => {
  const id = characterId.value;
  const owner = character.value;
  if (!props.fit || !id || !owner || busy.value) {
    return;
  }
  const tabId = props.tabId;
  const description = props.link?.description ?? '';
  const fit = JSON.parse(JSON.stringify(props.fit)) as Fit;
  busy.value = true;
  message.value = undefined;
  try {
    const body = buildEsiFitting(fit, saveName.value, description, await loadExportDetails(fit));
    const problem = esiFittingProblem(body);
    if (problem) {
      fail(
        i18n.t(`fitting.character.problem.${problem}`, {
          count: body.items.length,
          max: problem === 'name' ? FITTING_LIMITS.name : FITTING_LIMITS.items,
        }),
      );
      return;
    }
    const { created, deleteError } = replace
      ? await replaceFitting(id, replace.fittingId, body)
      : { created: await createFitting(id, body), deleteError: undefined };
    patchList(id, replace && !deleteError ? replace.fittingId : undefined, created);
    emit('saved', tabId, {
      characterId: id,
      fittingId: created.fitting_id,
      name: created.name,
      description: created.description,
    });
    if (replace && deleteError) {
      fail(
        i18n.t('fitting.character.deleteOldFailed', {
          name: replace.name,
          reason: errorText(deleteError),
        }),
      );
    } else {
      message.value = {
        kind: 'ok',
        text: i18n.t(replace ? 'fitting.character.overwritten' : 'fitting.character.saved', {
          character: owner.name,
        }),
      };
    }
  } catch (error) {
    fail(isUnknownOutcome(error) ? i18n.t('fitting.character.unknown') : errorText(error));
  } finally {
    confirming.value = undefined;
    busy.value = false;
  }
};

const remove = async (fitting: EsiFitting) => {
  const id = characterId.value;
  if (!id || busy.value) {
    return;
  }
  busy.value = true;
  message.value = undefined;
  try {
    await deleteFitting(id, fitting.fitting_id);
    patchList(id, fitting.fitting_id);
    emit('removed', id, fitting);
  } catch (error) {
    fail(errorText(error));
  } finally {
    confirming.value = undefined;
    busy.value = false;
  }
};

const open = async (fitting: EsiFitting) => {
  const id = characterId.value;
  if (!id || busy.value) {
    return;
  }
  busy.value = true;
  message.value = undefined;
  try {
    if (await props.openFitting(fitting, id)) {
      emit('update:show', false);
    } else {
      fail(i18n.t('fitting.window.maxTabs'));
    }
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error));
  } finally {
    busy.value = false;
  }
};

watch(
  () => props.show,
  (show) => {
    if (!show) {
      return;
    }
    confirming.value = undefined;
    message.value = undefined;
    saveName.value = props.name;
    const known = (id: number | null | undefined) =>
      tokens.characters.some((entry) => entry.id === id) ? id : undefined;
    characterId.value =
      known(props.link?.characterId) ??
      known(characterId.value) ??
      known(tokens.activeId) ??
      tokens.characters[0]?.id ??
      null;
    void load();
  },
  { immediate: true },
);

watch(characterId, () => {
  confirming.value = undefined;
  message.value = undefined;
  if (props.show) {
    void load();
  }
});
</script>

<style scoped>
.ef,
.ef-block {
  display: flex;
  flex-direction: column;
  gap: var(--s3);
}

.ef-block {
  padding-top: var(--s4);
  border-top: 1px solid var(--line-soft);
}

.ef h4,
.ef p {
  margin: 0;
}

.ef-note {
  color: var(--muted);
  font-size: var(--t-sm);
}

.ef-warn,
.ef-message.is-error {
  color: #ff8a80;
  font-size: var(--t-sm);
}

.ef-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.ef-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s3);
}

.ef-confirm {
  display: flex;
  flex-basis: 100%;
  flex-direction: column;
  gap: var(--s3);
  padding: var(--s3);
  border: 1px solid var(--line-strong);
  font-size: var(--t-sm);
}

/* 按钮默认转大写，会改变装配名的样子 */
.ef-overwrite {
  text-transform: none;
}

.ef-list {
  max-height: 40vh;
  margin: 0;
  padding: 0;
  overflow-y: auto;
  list-style: none;
}

.ef-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--s3);
  padding: var(--s2) 0;
  border-top: 1px solid var(--line-soft);
}

.ef-icon {
  width: 28px;
  height: 28px;
}

.ef-name {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
  overflow-wrap: anywhere;
  font-size: var(--t-sm);
}
</style>
