import type { GlobalThemeOverrides } from 'naive-ui';

/**
 * Naive UI 主题覆盖：把组件颜色/圆角/字号映射到 theme.css 的 Photon 令牌。
 * 与 theme.css 里的变量保持一致，改色只改 token。
 */
const FONT_UI =
  "'Eve Sans Neue', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', 'Noto Sans SC', " +
  "'Noto Sans JP', 'Noto Sans KR', Meiryo, 'Yu Gothic', 'Malgun Gothic', 'Segoe UI', Arial, " +
  'system-ui, sans-serif';
const FONT_MONO =
  "ui-monospace, 'Cascadia Mono', 'Segoe UI Mono', Consolas, 'Liberation Mono', monospace";

/** 标准档（根字号 14px）下的主题覆盖；字号与控件尺寸用 `scaleThemeOverrides` 随字体档位缩放 */
export const themeOverrides: GlobalThemeOverrides = {
  common: {
    fontFamily: FONT_UI,
    fontFamilyMono: FONT_MONO,
    fontSize: '14px',
    fontSizeMini: '11px',
    fontSizeTiny: '12px',
    fontSizeSmall: '13px',
    fontSizeMedium: '14px',
    fontSizeLarge: '17px',
    fontSizeHuge: '21px',
    lineHeight: '1.55',
    borderRadius: '2px',
    borderRadiusSmall: '2px',
    heightMini: '22px',
    heightTiny: '24px',
    heightSmall: '28px',
    heightMedium: '32px',
    heightLarge: '38px',
    heightHuge: '44px',

    primaryColor: '#55b7d4',
    primaryColorHover: '#6fc6e4',
    primaryColorPressed: '#2d7187',
    primaryColorSuppl: '#55b7d4',
    infoColor: '#55b7d4',
    infoColorHover: '#6fc6e4',
    infoColorPressed: '#2d7187',
    successColor: '#69b38a',
    successColorHover: '#7cc79c',
    successColorPressed: '#4f9770',
    warningColor: '#d7a34a',
    warningColorHover: '#e6b562',
    warningColorPressed: '#b3863a',
    errorColor: '#e86b63',
    errorColorHover: '#f0847c',
    errorColorPressed: '#c45b55',

    textColorBase: '#cbd8e2',
    textColor1: '#cbd8e2',
    textColor2: '#a7bec8',
    textColor3: '#7e94a2',
    textColorDisabled: '#5f7684',
    placeholderColor: '#5f7684',
    placeholderColorDisabled: '#4a5f6b',
    iconColor: '#7e94a2',
    iconColorHover: '#cbd8e2',
    iconColorPressed: '#cbd8e2',
    iconColorDisabled: '#4a5f6b',

    bodyColor: '#05080b',
    cardColor: '#0d151d',
    modalColor: '#0d151d',
    popoverColor: '#0b141c',
    tableColor: 'transparent',
    tableColorHover: '#111f2a',
    tableHeaderColor: '#111c26',
    tableColorStriped: '#09121a',
    inputColor: '#071019',
    inputColorDisabled: '#0b141c',
    actionColor: '#111c26',
    hoverColor: '#111f2a',
    pressedColor: '#0e1a24',
    tagColor: '#0d151d',
    avatarColor: '#111c26',
    codeColor: '#071019',
    scrollbarColor: '#263743',
    scrollbarColorHover: '#3a5565',

    borderColor: '#263743',
    dividerColor: '#1a2934',
    closeIconColor: '#7e94a2',
    closeIconColorHover: '#cbd8e2',
    closeColorHover: '#111f2a',
    clearColor: '#7e94a2',
    clearColorHover: '#cbd8e2',
    progressRailColor: '#1a2934',

    boxShadow1: '0 4px 14px rgba(0, 0, 0, 0.45)',
    boxShadow2: '0 8px 24px rgba(0, 0, 0, 0.5)',
    boxShadow3: '0 18px 44px rgba(0, 0, 0, 0.55)',
  },

  Button: {
    textColor: '#cbd8e2',
    textColorHover: '#eaf7ff',
    textColorPressed: '#cbd8e2',
    textColorFocus: '#eaf7ff',
    textColorDisabled: '#5f7684',
    textColorPrimary: '#dff6ff',
    textColorHoverPrimary: '#ffffff',
    textColorPressedPrimary: '#dff6ff',
    textColorFocusPrimary: '#ffffff',
    textColorText: '#a7bec8',
    textColorTextHover: '#55b7d4',
    textColorTextPressed: '#55b7d4',
    textColorTextFocus: '#55b7d4',
    color: '#101c26',
    colorHover: '#172735',
    colorPressed: '#0e1a24',
    colorFocus: '#172735',
    colorPrimary: '#17313d',
    colorHoverPrimary: '#1d3d4c',
    colorPressedPrimary: '#122730',
    colorFocusPrimary: '#1d3d4c',
    border: '1px solid #3a5565',
    borderHover: '1px solid #55b7d4',
    borderPressed: '1px solid #2d7187',
    borderFocus: '1px solid #55b7d4',
    borderPrimary: '1px solid #55b7d4',
    borderHoverPrimary: '1px solid #6fc6e4',
    borderPressedPrimary: '1px solid #2d7187',
    borderFocusPrimary: '1px solid #6fc6e4',
    rippleColor: 'rgba(85, 183, 212, 0.28)',
    textColorGhost: '#cbd8e2',
    fontWeight: '600',
    fontWeightStrong: '700',
  },

  Card: {
    color: '#0d151d',
    colorEmbedded: '#0d151d',
    borderColor: '#263743',
    borderRadius: '2px',
    titleFontSizeHuge: '16px',
    titleFontWeight: '700',
    paddingHuge: '0',
    closeColorHover: '#111f2a',
    boxShadow: 'none',
  },

  Input: {
    color: '#071019',
    colorFocus: '#071019',
    colorDisabled: '#0b141c',
    textColor: '#cbd8e2',
    textColorDisabled: '#5f7684',
    placeholderColor: '#5f7684',
    caretColor: '#55b7d4',
    border: '1px solid #263743',
    borderHover: '1px solid #3a5565',
    borderFocus: '1px solid #55b7d4',
    borderDisabled: '1px solid #1a2934',
    borderRadius: '2px',
    boxShadowFocus: 'none',
    boxShadowHover: 'none',
    boxShadowDisabled: 'none',
  },

  InputNumber: {
    color: '#071019',
    border: '1px solid #263743',
    borderHover: '1px solid #3a5565',
    borderFocus: '1px solid #55b7d4',
    borderRadius: '2px',
    boxShadowFocus: 'none',
  },

  Select: {
    peers: {
      InternalSelection: {
        color: '#071019',
        colorActive: '#071019',
        border: '1px solid #263743',
        borderHover: '1px solid #3a5565',
        borderActive: '1px solid #55b7d4',
        borderFocus: '1px solid #55b7d4',
        boxShadowActive: 'none',
        boxShadowFocus: 'none',
        borderRadius: '2px',
        textColor: '#cbd8e2',
        placeholderColor: '#5f7684',
      },
      InternalSelectMenu: {
        color: '#0b141c',
        optionTextColor: '#cbd8e2',
        optionTextColorActive: '#dff6ff',
        optionColorActive: '#17313d',
        optionColorPending: '#111f2a',
        borderRadius: '2px',
      },
    },
  },

  DataTable: {
    color: 'transparent',
    thColor: '#111c26',
    thColorHover: '#15222e',
    tdColor: 'transparent',
    tdColorHover: '#111f2a',
    tdColorStriped: '#09121a',
    borderColor: '#1a2934',
    thBorderColor: '#263743',
    thTextColor: '#7e94a2',
    tdTextColor: '#cbd8e2',
    thFontWeight: '600',
    borderRadius: '2px',
    thPaddingSmall: '6px 10px',
    tdPaddingSmall: '6px 10px',
  },

  Tabs: {
    tabTextColorLine: '#7e94a2',
    tabTextColorHoverLine: '#cbd8e2',
    tabTextColorActiveLine: '#dff6ff',
    barColor: '#55b7d4',
    tabFontWeightActive: '700',
    tabFontWeight: '600',
    tabBorderColor: '#263743',
    paneTextColor: '#cbd8e2',
  },

  Breadcrumb: {
    itemTextColor: '#7e94a2',
    itemTextColorHover: '#55b7d4',
    itemTextColorPressed: '#55b7d4',
    itemTextColorActive: '#cbd8e2',
    separatorColor: '#3a5565',
    fontSize: '13px',
  },

  Pagination: {
    itemColor: 'transparent',
    itemTextColor: '#7e94a2',
    itemColorHover: '#111f2a',
    itemTextColorHover: '#cbd8e2',
    itemColorActive: '#17313d',
    itemTextColorActive: '#dff6ff',
    itemBorder: '1px solid transparent',
    itemBorderActive: '1px solid #55b7d4',
    itemBorderRadius: '2px',
    itemSize: '26px',
  },

  Switch: {
    railColor: '#172735',
    railColorActive: '#2d7187',
    buttonColor: '#0d151d',
    // 滑块是深色的，默认的黑色图标看不见
    iconColor: '#cbd8e2',
    boxShadowFocus: 'none',
  },

  Popover: {
    color: '#0b141c',
    borderColor: '#3a5565',
    borderRadius: '2px',
    textColor: '#cbd8e2',
  },

  Alert: {
    borderRadius: '2px',
    titleFontWeight: '700',
    padding: '10px 14px',
  },

  Result: {
    iconColorError: '#e86b63',
    iconColorInfo: '#55b7d4',
    iconColorSuccess: '#69b38a',
    iconColorWarning: '#d7a34a',
    iconColor404: '#55b7d4',
    textColor: '#a7bec8',
    titleFontSize: '20px',
    titleFontWeight: '700',
  },

  Skeleton: {
    color: '#111c26',
    colorEnd: '#16232e',
    borderRadius: '2px',
  },

  List: {
    color: 'transparent',
    borderColor: '#1a2934',
    borderRadius: '2px',
  },

  Thing: {
    titleTextColor: '#cbd8e2',
    textColor: '#a7bec8',
    descriptionTextColor: '#7e94a2',
    titleFontWeight: '700',
  },

  Collapse: {
    titleTextColor: '#cbd8e2',
    titleTextColorHover: '#55b7d4',
    arrowColor: '#7e94a2',
    dividerColor: '#1a2934',
    borderRadius: '2px',
  },

  Empty: {
    iconColor: '#3a5565',
    textColor: '#7e94a2',
  },

  Statistic: {
    labelFontSize: '12px',
    labelTextColor: '#7e94a2',
    valueFontSize: '20px',
    valueTextColor: '#55b7d4',
    valueFontWeight: '600',
    suffixTextColor: '#7e94a2',
  },

  Tag: {
    borderRadius: '2px',
    textColor: '#a7bec8',
    color: '#111c26',
    border: '1px solid #263743',
  },

  Divider: {
    color: '#1a2934',
    textColor: '#7e94a2',
  },

  Menu: {
    color: '#0d151d',
    itemTextColor: '#a7bec8',
    itemTextColorHover: '#cbd8e2',
    itemTextColorActive: '#dff6ff',
    itemColorActive: '#17313d',
    itemColorHover: '#111f2a',
    borderRadius: '2px',
  },
};

const SCALED_KEY = /FontSize|^fontSize|^height[A-Z]|^itemSize$/;

const scaleValue = (value: string, factor: number): string => {
  const match = /^(\d+(?:\.\d+)?)px$/.exec(value);
  return match ? `${+(Number(match[1]) * factor).toFixed(2)}px` : value;
};

const scaleNode = <T>(node: T, factor: number): T => {
  if (!node || typeof node !== 'object') return node;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
    if (typeof value === 'string' && SCALED_KEY.test(key)) out[key] = scaleValue(value, factor);
    else out[key] = scaleNode(value, factor);
  }
  return out as T;
};

/** 按字号系数缩放 Naive 的字号和控件高度（颜色、圆角等不动） */
export const scaleThemeOverrides = (factor: number): GlobalThemeOverrides =>
  factor === 1 ? themeOverrides : scaleNode(themeOverrides, factor);
