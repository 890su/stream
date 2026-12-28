// Loads and validates task-command contracts and registry-defined action parameters for both HTTP entrances.
import { readFileSync } from 'node:fs';
import { check, type Schema } from '../contracts/validate.ts';
import { HttpError } from '../server/errors.ts';

export type Params = Record<string, unknown>;
export interface Command { id: string; action: string; expected_version: string; params: Params }
export interface Receipt { id: string; task: string; status: 'done'; version: string }
export interface Rule { states: string[]; role: 'take' | 'doer' | 'keeper'; change?: Params; remote_only?: boolean; claim?: boolean; report?: string; worked?: boolean }
export interface Definition { entry?: boolean; execution?: 'scheduled' | 'waiting'; title: string; params: Record<string, Schema>; required?: string[]; local?: Rule; orders?: Rule }
const schema = (name: string) => JSON.parse(readFileSync(new URL(`../../contracts/${name}.schema.json`, import.meta.url), 'utf8'));
export const commandSchema = schema('task-command');
export const actionsSchema = schema('task-actions');
export const resultSchema = schema('task-command-result');
export const config = JSON.parse(readFileSync(new URL('../../registry/task-actions.json', import.meta.url), 'utf8')) as {
  version: number; max_request_bytes: number; recover_ms: number; managed_fields: string[]; actions: Record<string, Definition>;
};
export const parameterSchema = (definition: Definition) => ({ type: 'object', additionalProperties: false, properties: definition.params, required: definition.required ?? [] });
export function validateCommand(value: unknown): Command {
  check(value, commandSchema, 'command');
  const command = value as Command;
  const definition = config.actions[command.action];
  if (!definition) throw new HttpError(400, 'Неизвестное действие задачи');
  check(command.params, parameterSchema(definition), 'command.params');
  return command;
}
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object') return `{${Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`).join(',')}}`;
  return JSON.stringify(value);
}
