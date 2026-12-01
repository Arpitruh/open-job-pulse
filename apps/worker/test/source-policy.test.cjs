const { test } = require('node:test');
const assert = require('node:assert/strict');
const { safePublicUrl, validateSource } = require('../../../packages/queue/src/source-policy.ts');
const { isPublicIpv4, safeHttpConfig } = require('../src/lib/safe-http.ts');

test('official source URL is accepted and fragment stripped', () => {
  assert.equal(validateSource('GREENHOUSE', 'https://boards-api.greenhouse.io/v1/boards/stripe/jobs#jobs'),
    'https://boards-api.greenhouse.io/v1/boards/stripe/jobs');
  assert.equal(validateSource('RSS_ATOM', 'https://feeds.publisher.org/jobs.xml'), 'https://feeds.publisher.org/jobs.xml');
});
test('unsafe URLs and unsupported adapters are rejected', () => {
  for (const url of ['http://feeds.publisher.org/jobs', 'https://127.0.0.1/', 'https://2130706433/', 'https://[::1]/', 'https://user:pw@remote.org/', 'https://remote.org:8443/', 'https://service.internal/']) {
    assert.throws(() => safePublicUrl(url), undefined, url);
  }
  assert.throws(() => validateSource('GREENHOUSE', 'https://greenhouse.io.attacker.org/'));
  assert.throws(() => validateSource('CUSTOM_PLUGIN', 'https://public.org/'));
});
test('DNS socket policy blocks private, reserved and metadata destinations', () => {
  for (const address of ['127.0.0.1','169.254.169.254','10.10.10.10','172.16.0.1','192.168.1.1','100.64.0.1','0.0.0.0','224.0.0.1','::1','198.51.100.1','203.0.113.2']) {
    assert.equal(isPublicIpv4(address), false, address);
  }
  assert.equal(isPublicIpv4('8.8.8.8'), true);
  assert.equal(isPublicIpv4('1.1.1.1'), true);
  assert.equal(safeHttpConfig('https://feeds.publisher.org/jobs.xml').maxRedirects, 0);
  assert.equal(safeHttpConfig('https://feeds.publisher.org/jobs.xml').proxy, false);
});
