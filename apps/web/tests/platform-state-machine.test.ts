import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TenantStatus } from '@prisma/client';
import { ApiError } from '../src/lib/api/rest';
import { assertValidTransition, restoreTarget, type TenantCommand } from '../src/lib/platform/state-machine';

const ALL_STATUSES = [TenantStatus.PREPARATION, TenantStatus.ACTIVE, TenantStatus.SUSPENDED, TenantStatus.ARCHIVED];

const VALID: Array<[TenantCommand, TenantStatus]> = [
  ['activate', TenantStatus.PREPARATION],
  ['suspend', TenantStatus.ACTIVE],
  ['reactivate', TenantStatus.SUSPENDED],
  ['archive', TenantStatus.PREPARATION],
  ['archive', TenantStatus.SUSPENDED],
  ['restore', TenantStatus.ARCHIVED],
];

test('valid transitions do not throw', () => {
  for (const [command, from] of VALID) {
    assert.doesNotThrow(() => assertValidTransition(command, from));
  }
});

test('every transition not in the table returns TENANT_STATE_CONFLICT', () => {
  const commands: TenantCommand[] = ['activate', 'suspend', 'reactivate', 'archive', 'restore'];
  const validSet = new Set(VALID.map(([command, from]) => `${command}:${from}`));
  for (const command of commands) {
    for (const from of ALL_STATUSES) {
      if (validSet.has(`${command}:${from}`)) continue;
      assert.throws(
        () => assertValidTransition(command, from),
        (error: unknown) => error instanceof ApiError && error.code === 'TENANT_STATE_CONFLICT' && error.status === 409,
        `${command} from ${from} should be a state conflict`,
      );
    }
  }
});

test('restoreTarget resumes drafts at PREPARATION and previously-active tenants at SUSPENDED', () => {
  assert.equal(restoreTarget(null), TenantStatus.PREPARATION);
  assert.equal(restoreTarget(new Date()), TenantStatus.SUSPENDED);
});
