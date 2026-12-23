<template>
  <fieldset class="badge-picker">
    <legend>{{ $t(`icons.corner.${corner}`) }}</legend>
    <div v-for="set in BADGE_SETS" :key="set" class="badge-row">
      <span class="muted badge-set">{{ $t(`icons.set.${set}`) }}</span>
      <div
        v-for="group in groups(set)"
        :key="group.key"
        :class="['badge-group', group.key]"
        :role="group.label && 'group'"
        :aria-label="group.label"
        :title="group.label"
      >
        <button
          v-for="name in group.names"
          :key="name"
          type="button"
          class="badge-option"
          :title="`${corner}-${name}`"
          :aria-label="`${$t(`icons.set.${set}`)} ${corner}-${name}`"
          :aria-pressed="value?.set === set && value.name === name"
          @click="toggle(set, name)"
        >
          <img
            :src="`${base}/badges/${set}/${corner}-${name}.png`"
            alt=""
            width="16"
            height="16"
            @error="missing.add(`${set}/${name}`)"
          />
        </button>
      </div>
    </div>
    <p v-if="missing.size" class="muted badge-missing">
      {{ $t('icons.missingBadges', { count: missing.size }) }}
    </p>
  </fieldset>
</template>

<script setup lang="ts">
import { reactive } from 'vue';
import { useI18n } from 'vue-i18n';
import {
  BADGE_SETS,
  badgeNames,
  isUnpublishedBadge,
  type BadgeSet,
  type Corner,
  type PlacedBadge,
} from '../domain/composition';

const props = defineProps<{ corner: Corner; base: string; value?: PlacedBadge }>();
const emit = defineEmits<{ change: [value: PlacedBadge | undefined] }>();

/** 这个版本的图标服务里没有的角标：不列出来，只说明有几个 */
const missing = reactive(new Set<string>());

const { t } = useI18n();
/** 一行里先是正常使用的角标，再是未发布的；空的组不显示 */
const groups = (set: BadgeSet) => {
  const names = badgeNames(set, props.corner).filter((name) => !missing.has(`${set}/${name}`));
  return [
    {
      key: 'published',
      label: undefined,
      names: names.filter((name) => !isUnpublishedBadge(name)),
    },
    { key: 'unpublished', label: t('search.unpublished'), names: names.filter(isUnpublishedBadge) },
  ].filter((group) => group.names.length > 0);
};

/** 再点一次已选的就取消 */
const toggle = (set: BadgeSet, name: string) => {
  const selected = props.value?.set === set && props.value.name === name;
  emit('change', selected ? undefined : { set, name });
};
</script>

<style scoped>
.badge-picker {
  min-width: 0;
  margin: 0;
  padding: 0;
  border: 0;
}
.badge-picker legend {
  padding: 0 0 var(--s2);
}
.badge-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--s2);
  margin-bottom: var(--s2);
}
/* 正常使用的一组不成盒子，按钮照常逐个换行；未发布的一组不拆开，换行后左边的分隔线还在 */
.badge-group.published {
  display: contents;
}
.badge-group.unpublished {
  display: inline-flex;
  gap: var(--s2);
  margin-left: var(--s2);
  padding-left: var(--s4);
  border-left: 1px solid var(--line-strong, var(--muted));
}
.badge-missing {
  margin: 0;
  font-size: var(--t-sm);
}
.badge-set {
  min-width: 4em;
  font-size: var(--t-sm);
}
.badge-option {
  display: inline-flex;
  padding: 7px;
  background: var(--panel-inset);
  border: 1px solid var(--line);
  border-radius: var(--radius);
  cursor: pointer;
}
.badge-option:hover {
  background: var(--button-bg-hover);
}
.badge-option[aria-pressed='true'] {
  background: var(--accent-soft);
  border-color: var(--accent);
}
</style>
