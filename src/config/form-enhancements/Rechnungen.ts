import type { FormEnhancements } from './types';

export const formEnhancements: FormEnhancements = {
  fieldOrder: [
    'rechnungsnummer',
    'rechnungsdatum',
    'faelligkeitsdatum',
    'status',
    'kunde',
    'auftrag',
    'nettobetrag',
    'mwst_satz',
    'mwst_betrag',
    'bruttobetrag',
    'bemerkungen',
  ],
  defaults: {
    'rechnungsdatum': { kind: 'today' },
    'faelligkeitsdatum': { kind: 'todayOffset', days: 14 },
    'status': { kind: 'lookup', key: 'offen', label: 'Offen' },
    'mwst_satz': { kind: 'lookup', key: 'mwst_19', label: '19 %' },
  },
  computed: {
    'mwst_betrag': (_fields, ctx) => {
      const netto = ctx.num('nettobetrag');
      const satzKey = ctx.lookupKey('mwst_satz');
      const satz = satzKey === 'mwst_19'
        ? 0.19
        : satzKey === 'mwst_7'
        ? 0.07
        : 0;
      return netto * satz;
    },
    'bruttobetrag': (_fields, ctx) => {
      const netto = ctx.num('nettobetrag');
      const mwstKey = ctx.lookupKey('mwst_satz');
      const mwstSatz = mwstKey === 'mwst_19'
        ? 0.19
        : mwstKey === 'mwst_7'
        ? 0.07
        : 0;
      return netto + (netto * mwstSatz);
    },
  },
};

export const computedDeps: Record<string, string[]> = {
  'mwst_betrag': ['nettobetrag', 'mwst_satz'],
  'bruttobetrag': ['nettobetrag', 'mwst_satz'],
};
export const computedApplookupRefs: Record<string, {lookupKey: string}[]> = {};
