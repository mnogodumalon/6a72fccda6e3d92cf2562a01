import type { FormEnhancements } from './types';

export const formEnhancements: FormEnhancements = {
  fieldOrder: [
    'rechnungsnummer',
    { row: ['rechnungsdatum', 'faelligkeitsdatum'], cols: '1fr 1fr' },
    'status',
    'nettobetrag',
    'mwst_satz',
    'bruttobetrag',
    { row: ['kunde', 'auftrag'], cols: '1fr 1fr' },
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
      const satz = satzKey === 'mwst_19' ? 0.19 : satzKey === 'mwst_7' ? 0.07 : 0;
      return netto * satz;
    },
    'bruttobetrag': (_fields, ctx) => {
      const netto = ctx.num('nettobetrag');
      const satzKey = ctx.lookupKey('mwst_satz');
      const satz = satzKey === 'mwst_19' ? 0.19 : satzKey === 'mwst_7' ? 0.07 : 0;
      const mwst = netto * satz;
      return netto + mwst;
    },
  },
};

export const computedDeps: Record<string, string[]> = {
  'mwst_betrag': ['nettobetrag', 'mwst_satz'],
  'bruttobetrag': ['nettobetrag', 'mwst_satz'],
};

export const computedApplookupRefs: Record<string, {lookupKey: string}[]> = {};
