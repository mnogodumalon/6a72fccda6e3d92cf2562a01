import type { FormEnhancements } from './types';

export const formEnhancements: FormEnhancements = {
  fieldOrder: [
    'auftragsnummer',
    'status',
    { row: ['kunde', 'fahrzeug'], cols: '1fr 1fr' },
    { row: ['geplanter_termin', 'fertigstellung'], cols: '1fr 1fr' },
    'arbeitsbeschreibung',
    'bemerkungen',
  ],
  defaults: {
    'status': { kind: 'lookup', key: 'offen', label: 'Offen' },
    'geplanter_termin': { kind: 'today', withTime: true },
  },
  computed: {},
};

export const computedDeps: Record<string, string[]> = {};

export const computedApplookupRefs: Record<string, {lookupKey: string}[]> = {};
