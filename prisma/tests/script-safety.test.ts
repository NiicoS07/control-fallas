import assert from 'node:assert/strict';
import test from 'node:test';
import { requireDemoConfiguration, requireScriptPassword } from '../script-safety';

const password = 'Policy-Valid-Example9!';
const demo = {
  NODE_ENV: 'development',
  CF_ENVIRONMENT_NAME: 'development',
  ALLOW_DEMO_RECONCILIATION: '1',
  DATABASE_URL: 'postgresql://user:example@127.0.0.1:45678/cf_demo_tests',
  DEMO_PASSWORD: password,
};

test('script passwords reject missing, empty, weak and bcrypt-truncated values without revealing them', () => {
  for (const name of ['ADMIN_PASSWORD', 'DEMO_PASSWORD'] as const) {
    for (const value of [undefined, '', '   ', 'short', 'lowercase-only', 'UppercaseOnly!', 'NoSymbolPassword9', 'NoDigitsPassword!', 'A9!' + 'á'.repeat(35)]) {
      assert.throws(() => requireScriptPassword({ [name]: value }, name), error => {
        assert.ok(error instanceof Error);
        if (value?.trim()) assert.ok(!error.message.includes(value));
        return true;
      });
    }
    assert.equal(requireScriptPassword({ [name]: password }, name), password);
  }
});

test('demo requires every explicit development guard', () => {
  for (const key of ['NODE_ENV', 'CF_ENVIRONMENT_NAME', 'ALLOW_DEMO_RECONCILIATION'] as const) {
    for (const value of [undefined, '', 'production', 'staging', 'test']) {
      assert.throws(() => requireDemoConfiguration({ ...demo, [key]: value }));
    }
  }
});

test('demo rejects remote, persistent, malformed and overridden connection targets', () => {
  for (const url of [
    '', 'not-a-url',
    'postgresql://user:example@production.invalid/cf_demo_tests',
    'postgresql://user:example@127.0.0.1:5433/cf_demo_tests',
    'postgresql://user:example@127.0.0.1:45678/control_fallas',
    'postgresql://user:example@127.0.0.1:45678/cf_demo_tests?host=production.invalid',
    'postgresql://user:example@127.0.0.1:45678/cf_demo_tests#fragment',
    'https://127.0.0.1:45678/cf_demo_tests',
  ]) {
    assert.throws(() => requireDemoConfiguration({ ...demo, DATABASE_URL: url }));
  }
  assert.equal(requireDemoConfiguration(demo).password, password);
});
