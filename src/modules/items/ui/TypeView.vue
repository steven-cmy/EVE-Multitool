<script setup lang="ts">
import ItemBrowserLayout from '@/modules/items/ui/browse/ItemBrowserLayout.vue';
import { computed, ref, watch } from 'vue';
import { getGroup, getType, pickLocale, type SdeType } from '@/core/sde';
import TypeImage from '@/shared/type/TypeImage.vue';
import TypeAttributes from '@/modules/items/ui/TypeAttributes.vue';
import { useTypeTabs } from '@/modules/items/ui/tabs/useTypeTabs';
import TypeRawData from '@/modules/items/ui/TypeRawData.vue';
import { Eye, EyeOff } from '@vicons/tabler';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';
import { useLanguageStore } from '@/core/settings/LanguageStore';

const props = defineProps({
  typeid: String,
});

const langStore = useLanguageStore();
const lang = computed(() => langStore.getShortLocale() ?? 'en');

const i18n = useI18n();
const loading = ref(true);
const error = ref<string>();
const notFound = ref(false);
const type = ref<SdeType>();

const name = computed(() => (type.value ? pickLocale(type.value.name, lang.value) : ''));

const publishedText = computed(() =>
  type.value?.published ? i18n.t('types.published') : i18n.t('types.unpublished'),
);

const isShip = ref(false);
const router = useRouter();
const fittingLink = computed(() =>
  type.value
    ? router.resolve({ name: 'fitting', query: { ship: String(type.value.typeID) } }).href
    : '',
);

const { tabs: extraTabs, componentOf } = useTypeTabs(type);

const load = async () => {
  loading.value = true;
  error.value = undefined;
  notFound.value = false;
  type.value = undefined;
  isShip.value = false;
  const id = Number(props.typeid);
  if (!Number.isFinite(id)) {
    notFound.value = true;
    loading.value = false;
    return;
  }
  try {
    const entry = await getType(id);
    if (!entry) {
      notFound.value = true;
      return;
    }
    type.value = entry;
    isShip.value = (await getGroup(entry.groupID).catch(() => undefined))?.categoryID === 6;
  } catch (err) {
    error.value = err instanceof Error ? err.message : String(err);
  } finally {
    loading.value = false;
  }
};

watch(() => props.typeid, load, { immediate: true });
</script>

<template>
  <ItemBrowserLayout :market-group-id="type?.marketGroupID" :group-id="type?.groupID">
    <n-result v-if="error" status="error" :title="$t('types.loadFailed')" :description="error" />
    <n-result
      v-else-if="notFound"
      status="404"
      :title="$t('types.notFound.title')"
      :description="$t('types.notFound.description')"
    />
    <template v-else>
      <section class="panel">
        <header class="panel-head type-panel-head">
          <div class="type-head">
            <span class="type-avatar">
              <n-skeleton v-if="loading || !type" height="56px" width="56px" />
              <TypeImage v-else :typeid="type.typeID" />
            </span>
            <div class="type-titles">
              <n-skeleton v-if="loading" text style="width: 14rem" />
              <template v-else-if="type">
                <h1>{{ name }}</h1>
              </template>
            </div>
            <div v-if="type" class="type-tools">
              <n-tooltip trigger="hover">
                <template #trigger>
                  <span
                    class="type-published"
                    :class="type.published ? 'is-published' : 'is-unpublished'"
                    role="img"
                    tabindex="0"
                    :aria-label="publishedText"
                  >
                    <n-icon size="18"><Eye v-if="type.published" /><EyeOff v-else /></n-icon>
                  </span>
                </template>
                {{ publishedText }}
              </n-tooltip>
              <n-button
                v-if="isShip"
                size="small"
                tag="a"
                :href="fittingLink"
                target="_blank"
                rel="noopener"
              >
                {{ $t('types.openInFitting') }}
              </n-button>
              <TypeRawData :type="type" />
            </div>
          </div>
        </header>

        <div class="panel-body">
          <TypeAttributes :type="type">
            <template #extra>
              <n-tab-pane
                v-for="tab in extraTabs"
                :key="`${type?.typeID}-${tab.key}`"
                :name="tab.key"
                :tab="$t(tab.labelKey)"
              >
                <component :is="componentOf(tab)" v-if="type" :type="type" />
              </n-tab-pane>
            </template>
          </TypeAttributes>
        </div>
      </section>
    </template>
  </ItemBrowserLayout>
</template>

<style scoped>
.type-panel-head {
  padding: var(--s6) var(--s7);
}

.type-tools {
  display: flex;
  align-items: center;
  gap: var(--s2);
  margin-left: auto;
  align-self: flex-start;
  flex: none;
}

.type-published {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  cursor: help;
}

.is-published {
  color: var(--ok);
}

.is-unpublished {
  color: var(--warn);
}

.type-paths {
  display: flex;
  flex-direction: column;
  gap: var(--s2);
  min-width: 0;
}
</style>
