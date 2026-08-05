import type { FormEnhancements } from './types';

export const formEnhancements: FormEnhancements = {
  fieldOrder: [
    'auftragsnummer',
    'status',
    'kunde',
    'fahrzeug',
    'geplanter_termin',
    'fertigstellung',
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
