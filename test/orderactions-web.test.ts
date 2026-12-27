// Checks serialization of browser form values against the task command contract.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { config, validateCommand } from '../src/taskactions/contracts.ts';
// @ts-expect-error Browser modules are deliberately buildless JavaScript.
import { commandParams } from '../web/orderactions.js';

test('finish form preserves a zero billable duration and omits an empty optional duration', () => {
  const form = config.actions.finish!.params;
  const make = (values: Record<string, string>) => validateCommand({
    id: randomUUID(), expected_version: 'order:4', action: 'finish', params: commandParams(form, values),
  }).params;
  assert.deepEqual(make({ result: '  Проверили  ', billable_min: '0' }), { result: 'Проверили', billable_min: 0 });
  assert.deepEqual(make({ result: 'Проверили', billable_min: '' }), { result: 'Проверили' });
  assert.throws(() => make({ result: ' ' }));
});
