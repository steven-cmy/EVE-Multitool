<template>
  <div class="bridges" data-test="bridge-panel">
    <n-checkbox v-model:checked="settings.use" data-test="bridge-use">{{
      $t('map.bridge.use')
    }}</n-checkbox>
    <p class="muted small">
      {{ $t('map.bridge.privateShort')
      }}<HelpHint :label="$t('help.about')">{{ $t('map.bridge.private') }}</HelpHint>
    </p>
    <p v-if="!saved" role="alert">{{ $t('map.bridge.notSaved') }}</p>

    <h3>{{ $t('map.bridge.add') }}</h3>
    <SystemPicker
      :value="from"
      :systems="universe.systems"
      :placeholder="$t('map.bridge.from')"
      @update:value="(id: number | undefined) => (from = id)"
    />
    <SystemPicker
      :value="to"
      :systems="universe.systems"
      :placeholder="$t('map.bridge.to')"
      @update:value="(id: number | undefined) => (to = id)"
    />
    <n-input
      v-model:value="text"
      type="textarea"
      size="small"
      :rows="3"
      :placeholder="$t('map.bridge.paste')"
      :aria-label="$t('map.bridge.paste')"
      data-test="bridge-text"
    />
    <div class="line">
      <n-radio-group
        v-model:value="access"
        size="small"
        name="map-bridge-access"
        :aria-label="$t('map.bridge.accessLabel')"
      >
        <n-radio-button :value="true">{{ $t('map.bridge.access') }}</n-radio-button>
        <n-radio-button :value="false">{{ $t('map.bridge.noAccess') }}</n-radio-button>
      </n-radio-group>
      <n-button
        size="small"
        type="primary"
        :disabled="!text.trim() && !(from && to && from !== to)"
        data-test="bridge-add"
        @click="addAll"
        >{{ $t('map.bridge.addRun') }}</n-button
      >
    </div>
    <p v-if="result" role="status" data-test="bridge-result">
      {{ $t('map.bridge.added', result) }}
    </p>
    <div v-if="bad.length" role="alert" data-test="bridge-bad">
      {{ $t('map.bridge.bad') }}
      <ul>
        <li v-for="row in bad" :key="row.line">{{ row.line }}: {{ row.text }}</li>
      </ul>
    </div>

    <h3>
      {{ $t('map.bridge.search')
      }}<HelpHint :label="$t('help.about')">{{ $t('map.bridge.searchNote') }}</HelpHint>
    </h3>
    <AuthHint
      v-if="!authorized || refused"
      :scopes="BRIDGE_SCOPES"
      :reason="$t('map.auth.bridges')"
      :refused="refused"
    />
    <n-button
      v-else
      size="small"
      class="start"
      :loading="searching"
      data-test="bridge-search"
      @click="search"
      >{{ $t('map.bridge.searchRun', { name: character?.name }) }}</n-button
    >
    <p v-if="searchError && !refused" role="alert">
      {{ $t(`map.mine.error.${searchError}`, { name: character?.name, seconds: '—' }) }}
    </p>

    <h3>
      {{ $t('map.bridge.list', { count: settings.rows.length })
      }}<HelpHint :label="$t('help.about')">{{ $t('map.bridge.rule') }}</HelpHint>
    </h3>
    <p v-if="!settings.rows.length" class="muted">{{ $t('map.bridge.empty') }}</p>
    <ul v-else>
      <li v-for="row in listed" :key="row.key" data-test="bridge-row">
        <div class="line">
          <button type="button" class="link" @click="emit('select', row.bridge.a)">
            {{ nameOf(row.bridge.a) }}
          </button>
          ↔
          <button type="button" class="link" @click="emit('select', row.bridge.b)">
            {{ nameOf(row.bridge.b) }}
          </button>
          <span class="muted num">{{ row.distance }}</span>
          <n-button
            size="tiny"
            class="end"
            :title="$t('map.bridge.change')"
            data-test="bridge-access"
            @click="setAccess(row.bridge, !row.bridge.access)"
          >
            <span
              class="swatch"
              :style="{ background: row.bridge.access ? BRIDGE_COLOR.open : BRIDGE_COLOR.closed }"
            />
            {{ $t(row.bridge.access ? 'map.bridge.access' : 'map.bridge.noAccess') }}
          </n-button>
          <n-button size="tiny" data-test="bridge-remove" @click="remove(row.bridge)">{{
            $t('map.bridge.remove')
          }}</n-button>
        </div>
        <span v-if="row.problem" class="small" role="note">{{
          $t(`map.bridge.problem.${row.problem}`)
        }}</span>
      </li>
    </ul>
    <n-button
      v-if="settings.rows.length"
      size="small"
      class="start"
      data-test="bridge-export"
      @click="copy"
      >{{ $t(copied ? 'map.share.copied' : 'map.bridge.export') }}</n-button
    >
  </div>
</template>

<script setup lang="ts">
import HelpHint from '@/shared/ui/HelpHint.vue';
import { isAuthError } from '@/core/esi/authed';
import { computed, ref } from 'vue';
import { copyText } from '@/shared/copyText';
import AuthHint from '@/shared/auth/AuthHint.vue';
import { lightYears } from '@/shared/route/jump';
import type { Universe } from '@/shared/route/universe';
import {
  BRIDGE_COLOR,
  BRIDGE_SCOPES,
  bridgeKey,
  bridgeProblem,
  bridgesText,
  type Bridge,
} from '../domain/bridges';
import SystemPicker from './SystemPicker.vue';
import type { BridgesState } from './useBridges';

/** 自己的跳桥列表：逐条加、成批粘贴、用角色查找 */
const props = defineProps<{ state: BridgesState; universe: Universe }>();
const emit = defineEmits<{ select: [id: number] }>();
const {
  settings,
  saved,
  add,
  parse,
  setAccess,
  remove,
  character,
  authorized,
  searching,
  searchError,
  find,
} = props.state;
const refused = computed(() => isAuthError(searchError.value));

const from = ref<number>();
const to = ref<number>();
const text = ref('');
const access = ref(true);
const result = ref<{ added: number; kept: number }>();
const bad = ref<{ line: number; text: string }[]>([]);
const addAll = async () => {
  const rows: Bridge[] = [];
  if (from.value && to.value && from.value !== to.value)
    rows.push({ a: from.value, b: to.value, access: access.value });
  const parsed = await parse(text.value, access.value);
  result.value = add([...rows, ...parsed.bridges]);
  bad.value = parsed.bad;
  // 认不出来的留在框里，改了再加
  text.value = parsed.bad.map((row) => row.text).join('\n');
  from.value = to.value = undefined;
};
const search = async () => {
  bad.value = [];
  result.value = await find();
};

const nameOf = (id: number) => props.universe.systems.get(id)?.name ?? String(id);
const listed = computed(() =>
  settings.rows.map((bridge) => {
    const [a, b] = [props.universe.systems.get(bridge.a), props.universe.systems.get(bridge.b)];
    return {
      bridge,
      key: bridgeKey(bridge.a, bridge.b),
      distance: a && b ? `${lightYears(a, b).toFixed(2)} ly` : '',
      problem: bridgeProblem(bridge, settings.rows, props.universe.systems),
    };
  }),
);
const copied = ref(false);
const copy = async () => {
  const content = bridgesText(settings.rows, nameOf);
  copied.value = await copyText(content);
  // 浏览器不允许复制时放进输入框里，自己复制
  if (!copied.value) text.value = content;
};
</script>

<style scoped>
.bridges {
  display: flex;
  flex-direction: column;
  gap: var(--s2);
}
.bridges p,
.bridges h3 {
  margin: 0;
}
ul {
  margin: 0;
  padding: 0;
  list-style: none;
}
.line {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s1) var(--s2);
  align-items: center;
  padding: 2px 0;
}
.end {
  margin-left: auto;
}
.start {
  align-self: flex-start;
}
.link {
  padding: 0;
  color: inherit;
  background: none;
  border: 0;
  cursor: pointer;
}
.swatch {
  display: inline-block;
  width: 8px;
  height: 8px;
  margin-right: var(--s1);
  border-radius: 50%;
}
.small {
  font-size: var(--t-sm);
}
.muted {
  color: var(--muted);
}
</style>
