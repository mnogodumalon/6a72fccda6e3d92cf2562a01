import type { Auftraege, Fahrzeuge, JahresinspektionPlanen, Rechnungen, RechnungsPdfErstellen } from './app';

export type EnrichedFahrzeuge = Fahrzeuge & {
  kundeName: string;
};

export type EnrichedAuftraege = Auftraege & {
  kundeName: string;
  fahrzeugName: string;
};

export type EnrichedRechnungen = Rechnungen & {
  kundeName: string;
  auftragName: string;
};

export type EnrichedJahresinspektionPlanen = JahresinspektionPlanen & {
  fahrzeugName: string;
};

export type EnrichedRechnungsPdfErstellen = RechnungsPdfErstellen & {
  rechnungName: string;
};
