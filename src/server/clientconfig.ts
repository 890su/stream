// What the client learns at start (/capture-config.json): limits and dictionaries from `registry/`. The same for Stream and for the
// tasks app (CONCEPT.md §2.16); what belongs to the owner — accounts, bots, how channels look — goes only to Stream.
import { captureConfig, composerConfig, contextsConfig, conversationsConfig, filtersConfig, kindsConfig, ordersConfig, peopleConfig, pulseConfig, tagConfig, tasksConfig, telegramConfig, worksConfig } from '../config.ts';
import type { OwnerSettings } from '../ownersettings.ts';

const tasks = () => ({ filed_templates: tasksConfig.templates.filter((template) => template.filed).map((template) => template.name),
  card: tasksConfig.card, report_fields: tasksConfig.report_fields, report_default: tasksConfig.report_default, currencies: tasksConfig.currencies, cancel_reasons: tasksConfig.cancel_reasons, review: tasksConfig.review,
  reports: Object.fromEntries(tasksConfig.templates.filter((template) => template.report).map((template) => [template.name, template.report])) });

const common = (archiveReadDays: number) => ({ ...captureConfig, composer: composerConfig, contexts: contextsConfig.defaults,
  works: { types: worksConfig.types, units: worksConfig.units, billable_step_min: worksConfig.billable_step_min, measure_hint: worksConfig.measure_hint },
  kinds: kindsConfig.kinds,
  tagging: tagConfig, conversations: { ...conversationsConfig, queue: { ...conversationsConfig.queue, archive_read_days: archiveReadDays } }, filters: filtersConfig.filters, pulse: pulseConfig, tasks: tasks() });

export function ownerClientConfig({ settings, aiTriage }: { settings?: OwnerSettings; aiTriage: boolean }): Record<string, unknown> {
  return { ...common(settings?.archiveReadDays() ?? 3),
    order_bots: Object.entries(ordersConfig.connectors).map(([id, item]) => ({ id, title: item.title, currency: item.currency })), ai_triage: aiTriage, channel_looks: settings?.channelLooks() ?? {}, people_reply: settings?.peopleReply() ?? {},
    telegram: { accounts: Object.fromEntries(Object.entries(telegramConfig.accounts).map(([key, account]) => [key, { title: account.title, connector: account.connector }])), address_book: telegramConfig.address_book } };
}

export function peopleClientConfig(): Record<string, unknown> {
  return { ...common(3), app: { ...peopleConfig.app, signin: 'link' }, order_bots: [], ai_triage: false, channel_looks: {}, telegram: { accounts: {}, address_book: telegramConfig.address_book } };
}
