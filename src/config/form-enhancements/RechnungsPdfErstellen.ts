import type { FormEnhancements } from './types';

export const formEnhancements: FormEnhancements = {
  fieldOrder: [
    'rechnung',
    { row: ['erstellt_am', 'erstellt_von'], cols: '1fr 1fr' },
    'anmerkungen',
  ],
  defaults: {
    'erstellt_am': { kind: 'today' },
  },
  computed: {},
};

export const computedDeps: Record<string, string[]> = {};

export const computedApplookupRefs: Record<string, {lookupKey: string}[]> = {};
