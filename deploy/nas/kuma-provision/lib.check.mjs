import test from 'node:test';
import assert from 'node:assert/strict';
import { withPublicUrl, expand, plan, defaultNotificationIds, mergeNotifications } from './lib.mjs';

const env = { ADMIN_TOKEN: 'tok', ADMIN_URL: 'http://server:8081' };
const entry = { name: 'a', type: 'json-query', url: '${ADMIN_URL}/x', headers: { Authorization: 'Bearer ${ADMIN_TOKEN}' } };

test('expand fills variables and reports unset ones', () => {
  assert.deepEqual(expand('${ADMIN_URL}/x', env), { value: 'http://server:8081/x', missing: [] });
  assert.deepEqual(expand({ u: '${NOPE}' }, env).missing, ['NOPE']);
});

test('plan creates, keeps, updates and skips; never deletes', () => {
  const created = plan([entry], new Map(), env)[0];
  assert.equal(created.action, 'create');
  assert.equal(created.payload.headers, '{"Authorization":"Bearer tok"}');
  const found = { ...created.payload, id: 1 };
  assert.equal(plan([entry], new Map([['a', found]]), env)[0].action, 'keep');
  const stale = { ...found, url: 'http://old/x' };
  const update = plan([entry], new Map([['a', stale]]), env)[0];
  assert.deepEqual([update.action, update.keys], ['update', ['url']]);
  assert.equal(plan([entry], new Map(), {})[0].action, 'skip');
  assert.equal(plan([entry], new Map([['manual', { id: 9 }]]), env).length, 1);
});

test('notifications: defaults are added, existing kept', () => {
  const defaults = defaultNotificationIds([{ id: 1, isDefault: true }, { id: 2, isDefault: false }]);
  assert.deepEqual(defaults, { 1: true });
  assert.deepEqual(mergeNotifications({ 5: true }, defaults), { 5: true, 1: true });
});

import { buildStatusPage } from './lib.mjs';
test('status page keeps only known monitors and hides addresses', () => {
  const page = buildStatusPage({ slug: 's', title: 't', groups: [{ name: 'g', monitors: ['a', 'gone'] }] }, new Map([['a', 7]]));
  assert.deepEqual(page.publicGroupList, [{ name: 'g', monitorList: [{ id: 7, sendUrl: false }] }]);
  assert.equal(page.config.slug, 's');
  assert.equal(page.config.analyticsType, null);
});

test('PUBLIC_URL: explicit value wins, else derived from APP_BASE_DOMAIN, invalid ignored', () => {
  const warnings = [];
  const warn = (m) => warnings.push(m);
  assert.equal(withPublicUrl({ APP_BASE_DOMAIN: 'Example.com' }, warn).PUBLIC_URL, 'https://api.example.com');
  assert.equal(withPublicUrl({ PUBLIC_URL: 'https://x.test', APP_BASE_DOMAIN: 'example.com' }, warn).PUBLIC_URL, 'https://x.test');
  assert.equal(withPublicUrl({ APP_BASE_DOMAIN: 'bad_domain/../x' }, warn).PUBLIC_URL, undefined);
  assert.deepEqual(warnings, ['ignoring APP_BASE_DOMAIN: not a valid domain name']);
  assert.equal(withPublicUrl({ APP_BASE_DOMAIN: 'localhost' }, warn).PUBLIC_URL, undefined);
  const none = {};
  assert.equal(withPublicUrl(none, warn), none);
  assert.equal(warnings.length, 2);
});
