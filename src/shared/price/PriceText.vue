<script setup lang="ts">
import { vTip } from '@/shared/ui/tip';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { useCopyFlash } from '@/shared/ui/copyValue';
import {
  EMPTY_PRICE,
  formatCompactPrice,
  formatPrice,
  isPrice,
  priceParts,
  type PriceValue,
} from './format';

/**
 * 会计格式价格：币种前缀靠左、数值靠右（占满所在容器宽度）。
 *
 * 复制优化：币种前缀与千分位符号都用 CSS 伪元素渲染（不在 DOM 文本里），
 * 因此选中复制得到的是不带千分位的数值，例如 `1234567.89`。
 * 需要纯文本（title、图表坐标、拼接句子）时用 `formatPrice`。
 */
const props = withDefaults(
  defineProps<{
    value: PriceValue;
    /** 币种前缀；传空字符串则不显示 */
    currency?: string;
    /** 紧凑写法（M/B），仅用于空间很紧的位置 */
    compact?: boolean;
    /** 行内：不撑满容器，用于句子中间 */
    inline?: boolean;
    /** 单击复制实际数值（不带千分位、币种）；默认不开，放在可点击的行或链接里时会和它们抢点击 */
    copyable?: boolean;
  }>(),
  { currency: 'ISK', compact: false, inline: false, copyable: false },
);

const { locale, t } = useI18n();
const { flashed, copy } = useCopyFlash();
const onCopy = () => {
  if (props.copyable) void copy(props.value);
};

const valid = computed(() => isPrice(props.value));
const text = computed(() => formatPrice(props.value, locale.value));
const parts = computed(() =>
  isPrice(props.value) && !props.compact ? priceParts(props.value, locale.value) : [],
);
const compactText = computed(() => formatCompactPrice(props.value));
const label = computed(() =>
  valid.value ? `${props.currency} ${props.compact ? compactText.value : text.value}`.trim() : EMPTY_PRICE,
);
</script>

<template>
  <span
    class="price"
    :class="{
      'price--inline': inline,
      'price--copy': copyable && valid,
      'price--flash': flashed,
    }"
    :aria-label="label"
    v-tip="copyable && valid ? t('app.clickToCopy') : undefined"
    @click="onCopy"
  >
    <span v-if="currency" class="price-cur" :data-cur="currency" aria-hidden="true" />
    <span class="price-num num" aria-hidden="true">
      <template v-if="!valid">{{ EMPTY_PRICE }}</template>
      <template v-else-if="compact">{{ compactText }}</template>
      <template v-else>
        <template v-for="(part, index) in parts" :key="index">
          <span v-if="part.type === 'group'" class="price-sep" :data-sep="part.value" />
          <template v-else>{{ part.value }}</template>
        </template>
      </template>
    </span>
  </span>
</template>

<style scoped>
.price {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 0.5em;
  white-space: nowrap;
}
.price--inline {
  display: inline-flex;
}
.price--copy {
  cursor: copy;
}
.price--copy:hover .price-num {
  text-decoration: underline dotted;
  text-underline-offset: 3px;
}
.price--flash {
  background: var(--ok-soft);
}
.price-cur {
  user-select: none;
  opacity: 0.7;
  font-size: 0.85em;
}
.price-cur::before {
  content: attr(data-cur);
}
.price-num {
  margin-inline-start: auto;
  text-align: end;
}
.price-sep {
  user-select: none;
}
.price-sep::before {
  content: attr(data-sep);
}
</style>
