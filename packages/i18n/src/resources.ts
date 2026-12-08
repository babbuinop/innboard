import type { SupportedLocale } from '@innboard/domain';
import enCommon from './locales/en/common.json';
import enErrors from './locales/en/errors.json';
import itCommon from './locales/it/common.json';
import itErrors from './locales/it/errors.json';
import enDevices from './locales/en/devices.json';
import itDevices from './locales/it/devices.json';
import enMaps from './locales/en/maps.json';
import enTable from './locales/en/table.json';
import itMaps from './locales/it/maps.json';
import itTable from './locales/it/table.json';
import enTokens from './locales/en/tokens.json';
import itTokens from './locales/it/tokens.json';
import enHandouts from './locales/en/handouts.json';
import itHandouts from './locales/it/handouts.json';
import enCampaigns from './locales/en/campaigns.json';
import itCampaigns from './locales/it/campaigns.json';
import enNotes from './locales/en/notes.json';
import itNotes from './locales/it/notes.json';
import enSessions from './locales/en/sessions.json';
import itSessions from './locales/it/sessions.json';

export const NAMESPACES = [
  'common',
  'errors',
  'devices',
  'table',
  'maps',
  'tokens',
  'handouts',
  'campaigns',
  'notes',
  'sessions',
] as const;
export type Namespace = (typeof NAMESPACES)[number];

/** English is the source language; every key must exist in every locale (tested). */
export const resources = {
  en: {
    common: enCommon,
    errors: enErrors,
    devices: enDevices,
    table: enTable,
    maps: enMaps,
    tokens: enTokens,
    handouts: enHandouts,
    campaigns: enCampaigns,
    notes: enNotes,
    sessions: enSessions,
  },
  it: {
    common: itCommon,
    errors: itErrors,
    devices: itDevices,
    table: itTable,
    maps: itMaps,
    tokens: itTokens,
    handouts: itHandouts,
    campaigns: itCampaigns,
    notes: itNotes,
    sessions: itSessions,
  },
} satisfies Record<SupportedLocale, Record<Namespace, unknown>>;
