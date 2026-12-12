// Pure helpers, kept apart so they can be tested without a Kuma server.

export const base = {
  parent: null,
  method: 'GET',
  interval: 60,
  retryInterval: 60,
  resendInterval: 0,
  maxretries: 2,
  timeout: 30,
  ignoreTls: false,
  upsideDown: false,
  expiryNotification: false,
  maxredirects: 10,
  accepted_statuscodes: ['200-299'],
  dns_resolve_type: 'A',
  dns_resolve_server: '1.1.1.1',
  docker_container: '',
  docker_host: null,
  proxyId: null,
  mqttUsername: '',
  mqttPassword: '',
  mqttTopic: '',
  mqttSuccessMessage: '',
  authMethod: null,
  httpBodyEncoding: 'json',
  body: null,
  headers: null,
  keyword: '',
  invertKeyword: false,
  jsonPath: '',
  jsonPathOperator: '==',
  expectedValue: '',
  conditions: [],
  description: '',
};

// Same rule as the web image: at least two labels of letters, digits and hyphens. Returns '' when invalid.
export function validDomain(value) {
  const domain = String(value ?? '').trim().toLowerCase();
  const label = '[a-z0-9]([a-z0-9-]*[a-z0-9])?';
  return domain.length <= 253 && new RegExp(`^${label}(\\.${label})+$`).test(domain) ? domain : '';
}

// PUBLIC_URL wins when set; otherwise it is https://api.<APP_BASE_DOMAIN>. An invalid domain is ignored
// and only the variable name is logged, never the value.
export function withPublicUrl(env, warn = () => {}) {
  if ((env.PUBLIC_URL ?? '').trim() !== '') return env;
  if ((env.APP_BASE_DOMAIN ?? '').trim() === '') return env;
  const domain = validDomain(env.APP_BASE_DOMAIN);
  if (!domain) {
    warn('ignoring APP_BASE_DOMAIN: not a valid domain name');
    return env;
  }
  return { ...env, PUBLIC_URL: `https://api.${domain}` };
}

// Replace ${VAR} in every string of a value. Returns { value, missing } where missing lists unset variables.
export function expand(value, env) {
  const missing = new Set();
  const walk = (item) => {
    if (typeof item === 'string') {
      return item.replace(/\$\{([A-Z0-9_]+)\}/g, (_, name) => {
        const got = env[name];
        if (got === undefined || got === '') {
          missing.add(name);
          return '';
        }
        return got;
      });
    }
    if (Array.isArray(item)) return item.map(walk);
    if (item && typeof item === 'object') return Object.fromEntries(Object.entries(item).map(([k, v]) => [k, walk(v)]));
    return item;
  };
  return { value: walk(value), missing: [...missing] };
}

// Turn a config entry into the payload Kuma expects (headers become a JSON string).
export function buildPayload(entry, defaults) {
  const payload = { ...base, ...defaults, ...entry };
  if (payload.headers && typeof payload.headers === 'object') payload.headers = JSON.stringify(payload.headers);
  return payload;
}

const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

// Keys whose declared value differs from what Kuma has.
export function changedKeys(payload, found) {
  return Object.keys(payload).filter((key) => key in found && !same(payload[key], found[key]));
}

// Decide what to do with each wanted monitor. existing: name -> monitor. Never plans a delete.
export function plan(wanted, existing, env, defaults = {}) {
  return wanted.map((entry) => {
    const { value, missing } = expand(entry, env);
    if (missing.length) return { name: entry.name, action: 'skip', reason: `unset: ${missing.join(', ')}` };
    const payload = buildPayload(value, defaults);
    const found = existing.get(payload.name);
    if (!found) return { name: payload.name, action: 'create', payload };
    const keys = changedKeys(payload, found);
    return keys.length
      ? { name: payload.name, action: 'update', payload, found, keys }
      : { name: payload.name, action: 'keep', payload, found };
  });
}

// Channels flagged "default enabled" in Kuma, as an id -> true map.
export function defaultNotificationIds(notifications) {
  return Object.fromEntries(notifications.filter((n) => n.isDefault).map((n) => [n.id, true]));
}

// Existing attachments are kept; default channels are added.
export function mergeNotifications(current, defaults) {
  return { ...(current ?? {}), ...defaults };
}

// Build the arguments of Kuma's saveStatusPage from a declared page. ids: monitor name -> id.
// Monitors that were skipped (no id) are left out. sendUrl false keeps monitor addresses off the page.
export function buildStatusPage(def, ids) {
  const config = {
    slug: def.slug,
    title: def.title,
    description: def.description ?? '',
    theme: def.theme ?? 'auto',
    autoRefreshInterval: def.autoRefreshInterval ?? 300,
    showTags: false,
    showPoweredBy: def.showPoweredBy ?? false,
    showCertificateExpiry: false,
    footerText: def.footerText ?? '',
    customCSS: def.customCSS ?? '',
    // 较新的 Kuma 要求这些字段存在，analyticsType 必须显式为 null，否则报 Invalid analytics type
    googleAnalyticsId: null,
    analyticsType: null,
    analyticsId: null,
    analyticsScriptUrl: null,
    analyticsConsentRequired: false,
    rssTitle: null,
    showOnlyLastHeartbeat: false,
    domainNameList: [],
    icon: '/icon.svg',
  };
  const publicGroupList = def.groups.map((group) => ({
    name: group.name,
    monitorList: group.monitors.filter((name) => ids.has(name)).map((name) => ({ id: ids.get(name), sendUrl: false })),
  }));
  return { slug: def.slug, config, publicGroupList };
}
