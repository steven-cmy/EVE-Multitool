<template>
  <p v-if="spawnsFailed" role="alert">
    {{ $t('dungeon.rats.failed') }}
    <n-button size="tiny" @click="emit('retry')">{{ $t('dungeon.retry') }}</n-button>
  </p>
  <p v-else-if="!data" role="status">{{ $t('dungeon.rats.loading') }}</p>
  <template v-else>
    <p v-if="data.plan.state !== 'known'" class="state" data-test="check-unknown">
      {{ $t(places.length ? 'dungeon.check.sentriesOnly' : 'dungeon.check.nothing') }}
      <HelpHint :label="$t('dungeon.help')">{{
        $t(`dungeon.rats.state.${data.plan.state}`)
      }}</HelpHint>
      <WikiCredit v-if="data.plan.page" :page="data.plan.page" />
    </p>
    <p v-else-if="!places.length" class="state" data-test="check-unknown">
      {{ $t('dungeon.check.noNames') }}
    </p>
    <template v-if="places.length">
      <div class="controls">
        <label>
          <span class="muted">{{ $t('dungeon.check.fit') }}</span>
          <n-select
            size="small"
            filterable
            :value="chosen?.savedID"
            :options="fits"
            :loading="!ready && !failed"
            :placeholder="
              chosen ? chosen.name || $t('dungeon.check.pasted') : $t('dungeon.check.choose')
            "
            data-test="check-fit"
            @update:value="pickSaved"
          />
        </label>
        <n-button
          size="small"
          :disabled="!ready"
          :aria-expanded="pasting"
          data-test="check-paste"
          @click="pasting = !pasting"
          >{{ $t('dungeon.check.paste') }}</n-button
        >
      </div>
      <form v-if="pasting" class="paste" @submit.prevent="readText">
        <n-input
          v-model:value="text"
          type="textarea"
          :rows="6"
          :placeholder="$t('dungeon.check.pasteHint')"
          :input-props="{ 'aria-label': $t('dungeon.check.pasteHint') }"
        />
        <p v-if="badText" role="alert">{{ badText }}</p>
        <n-button
          size="small"
          type="primary"
          attr-type="submit"
          :loading="reading"
          :disabled="!text.trim()"
          data-test="check-read"
          >{{ $t('dungeon.check.read') }}</n-button
        >
      </form>
      <p v-if="prepared" class="ship" data-test="check-ship">
        <TypeLabel :type-id="prepared.ship.typeID" :name="official(prepared.ship.name)" />
        <HelpHint :label="$t('dungeon.help')">{{ $t('dungeon.check.basis', { skills }) }}</HelpHint>
      </p>
      <p v-if="skipped.length" class="muted">
        {{ $t('dungeon.check.skipped', { names: skipped.join(', ') }) }}
      </p>
      <p v-if="failed" role="alert">
        {{ $t('dungeon.check.failed', { reason: failed }) }}
        <n-button v-if="!ready" size="tiny" @click="start">{{ $t('dungeon.retry') }}</n-button>
      </p>

      <p v-if="elsewhere" class="state" data-test="check-elsewhere">
        {{ $t('dungeon.check.elsewhere', { room: elsewhere }) }}
      </p>
      <div v-if="place" class="controls two">
        <label v-if="places.length > 1">
          <span class="muted">{{ $t('dungeon.rats.group.room') }}</span>
          <n-select
            v-model:value="placeKey"
            size="small"
            :options="
              places.map((one) => ({
                value: one.key,
                label: roomOf(one) || $t('dungeon.panel.room'),
              }))
            "
            data-test="check-room"
          />
        </label>
        <label v-if="modes.length > 1">
          <span class="muted">{{ $t('dungeon.check.mode.label') }}</span>
          <n-select
            v-model:value="wantedMode"
            size="small"
            :options="modes.map((value) => ({ value, label: $t(`dungeon.check.mode.${value}`) }))"
            data-test="check-mode"
          />
        </label>
        <label v-if="staged">
          <span class="muted">{{ $t('dungeon.check.delay') }}</span>
          <n-input-number
            v-model:value="delay"
            size="small"
            :min="0"
            :max="600"
            :precision="0"
            data-test="check-delay"
          />
        </label>
      </div>
      <p v-if="modes.length === 1 && modes[0] === 'all' && noWaves" class="state">
        {{ $t('dungeon.check.noWaves') }}
      </p>
      <n-checkbox-group v-if="mode === 'pick'" v-model:value="picked" class="picks">
        <n-checkbox
          v-for="{ key } in place?.slots"
          :key="key"
          :value="key"
          :label="waveName(key)"
          :data-test="`pick-${key}`"
        />
      </n-checkbox-group>

      <p v-if="!chosen && ready" class="state" data-test="check-empty">
        {{ $t('dungeon.check.empty') }}
      </p>
      <BusyArea v-if="chosen && !failed" :busy="busy" class="results">
        <template v-if="results">
          <p v-if="results.most" class="most" data-test="check-most">
            {{ mostText(results.most) }}
          </p>
          <CheckRow
            v-for="row in results.rows"
            :key="row.stack.join()"
            :title="stackName(results.place, row.stack)"
            :report="row.report"
            :calm="results.calm"
            @send="sendTo(results.place, row)"
          />
        </template>
        <p v-else class="muted" role="status">{{ $t('dungeon.check.calculating') }}</p>
      </BusyArea>
      <p class="muted" data-test="check-limits">
        {{ $t('dungeon.check.upper') }}
        <HelpHint :label="$t('dungeon.help')">{{ $t('dungeon.check.limits') }}</HelpHint>
      </p>
      <p v-if="data.plan.page" class="muted"><WikiCredit :page="data.plan.page" /></p>
    </template>
    <FloatingNotice v-if="notice" @close="notice = undefined">
      <p>{{ notice }}</p>
    </FloatingNotice>
  </template>
</template>

<script setup lang="ts">
import { computed, inject, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';
import type { Localized } from '@/core/sde/types';
import type { SiteWave } from '@/modules/fitting';
import BusyArea from '@/shared/settled/BusyArea.vue';
import TypeLabel from '@/shared/type/TypeLabel.vue';
import FloatingNotice from '@/shared/ui/FloatingNotice.vue';
import { isWhole, type Mode, modesOf, type Place, placesOf, type Stack } from '../domain/stacks';
import CheckRow from './CheckRow.vue';
import { FIT_MIX } from './fitMix';
import HelpHint from '@/shared/ui/HelpHint.vue';
import WikiCredit from './WikiCredit.vue';
import { type Results, type Row, useCheck } from './useCheck';
import { RATS, useRatText } from './useRatText';

/** 装配检查：选一套装配，看每一波、几波叠在一起扛不扛得住 */
const props = defineProps<{
  /** 站点或任务的名字，伤害预设用它 */
  site?: Localized;
  /** 图上正在看第几间（从 0 数）；总览时没有 */
  index?: number;
  spawnsFailed: boolean;
}>();
const emit = defineEmits<{ retry: [] }>();
const { t } = useI18n();
const router = useRouter();
const data = inject(RATS)!;
const fitMix = inject(FIT_MIX, undefined);
const { official, roomOf } = useRatText(() => data.value);

// ---------- 哪一间、怎么叠 ----------
/** 没有一只认得出名字和数值的，不能检查 */
const places = computed(() =>
  placesOf(data.value?.plan.groups ?? []).filter(({ slots }) =>
    slots.some(({ groups }) =>
      groups.some(({ rats }) =>
        rats.some(({ friend, kinds }) => !friend && kinds.some(({ forms }) => forms.length)),
      ),
    ),
  ),
);
const placeKey = ref<string>();
watch(
  [places, () => props.index],
  ([list, index]) => {
    const here = list.find(({ room }) => room !== undefined && room === index);
    if (here) placeKey.value = here.key;
    else if (!list.some(({ key }) => key === placeKey.value)) placeKey.value = list[0]?.key;
  },
  { immediate: true },
);
const place = computed(() => places.value.find(({ key }) => key === placeKey.value));
/** 图上看的这一间没有能检查的，下面是别的房间 */
const elsewhere = computed(() =>
  props.index === undefined || places.value.some(({ room }) => room === props.index)
    ? undefined
    : roomOf({ room: props.index }),
);
const noWaves = computed(() => place.value?.slots.some(({ key }) => key === 'unknown'));
const modes = computed(() => (place.value ? modesOf(place.value) : []));
const wantedMode = ref<Mode>('each');
const mode = computed(() =>
  modes.value.includes(wantedMode.value) ? wantedMode.value : modes.value[0],
);
const picked = ref<SiteWave[]>([]);
/** 自选时先勾上最早的两份 */
watch([place, mode], () => {
  picked.value = place.value?.slots.slice(0, 2).map(({ key }) => key) ?? [];
});
/** 分先后刷出来的才要问隔多久 */
const staged = computed(
  () => mode.value !== 'each' && !noWaves.value && (place.value?.slots.length ?? 0) > 1,
);
const delay = ref<number | null>(30);

const {
  busy,
  choose,
  chosen,
  failed,
  mix,
  paste,
  prepared,
  ready,
  results,
  saved,
  send,
  skills,
  start,
} = useCheck(() =>
  data.value && place.value && mode.value
    ? {
        data: data.value,
        place: place.value,
        mode: mode.value,
        picked: picked.value,
        delay: delay.value ?? 0,
      }
    : undefined,
);

/** 总表里的 ISK/EHP 按它算 */
watch(mix, (shares) => {
  if (!fitMix) return;
  const name = chosen.value?.name || t('dungeon.check.pasted');
  fitMix.value = shares && { name, shares: [...shares] };
});

// ---------- 装配 ----------
const fits = computed(() =>
  saved.value.map(({ savedID, name }) => ({ value: savedID!, label: name })),
);
const pasting = ref(false);
const text = ref('');
const badText = ref<string>();
const reading = ref(false);
const skipped = ref<string[]>([]);
const pickSaved = (id: string) => {
  skipped.value = [];
  choose(saved.value.find(({ savedID }) => savedID === id)!);
};
const readText = async () => {
  reading.value = true;
  badText.value = undefined;
  try {
    skipped.value = await paste(text.value);
    pasting.value = false;
    text.value = '';
  } catch (error) {
    badText.value = error instanceof Error ? error.message : String(error);
  }
  reading.value = false;
};

// ---------- 文字 ----------
const waveName = (key: SiteWave) => {
  if (key === 'sentries') return t('dungeon.kind.sentry');
  if (typeof key === 'string') return t(`dungeon.rats.wave.${key}`);
  return key ? t('dungeon.rats.wave.number', { number: key }) : t('dungeon.rats.wave.arrival');
};
const stackName = (where: Place, stack: Stack) =>
  isWhole(where, stack) ? t('dungeon.check.mode.all') : stack.map(waveName).join(' + ');
const mostText = ({ all, upTo }: NonNullable<Results['most']>) => {
  if (all) return t('dungeon.check.most.all');
  return upTo === undefined
    ? t('dungeon.check.most.none')
    : t('dungeon.check.most.upTo', { wave: waveName(upTo) });
};

// ---------- 送到装配工具 ----------
const notice = ref<string>();
const sendTo = (where: Place, { report, stack }: Row) => {
  if (!props.site || !report.shares) return;
  try {
    send({
      site: { ...props.site },
      ...(data.value!.rooms.length > 1 && where.room !== undefined && { room: where.room + 1 }),
      waves: isWhole(where, stack) ? 'all' : [...stack],
      damage: report.shares,
    });
  } catch {
    notice.value = t('dungeon.check.sendFailed');
    return;
  }
  void router.push({ name: 'fitting' });
};
</script>

<style scoped>
p {
  margin: 0 0 var(--s2);
}
.state {
  padding: var(--s2) var(--s3);
  background: var(--panel-inset);
  border: 1px solid var(--line);
}
.controls {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: var(--s2);
  align-items: end;
  margin-bottom: var(--s2);
}
.two {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}
.paste {
  display: grid;
  gap: var(--s2);
  justify-items: start;
  margin-bottom: var(--s2);
}
.ship {
  display: flex;
  flex-wrap: wrap;
  gap: 0 var(--s2);
  align-items: center;
}
.picks {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s1) var(--s3);
  margin-bottom: var(--s2);
}
.results {
  margin-bottom: var(--s2);
}
.most {
  font-weight: 700;
}
</style>
