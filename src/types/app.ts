// AUTOMATICALLY GENERATED TYPES - DO NOT EDIT

export type LookupValue = { key: string; label: string };
export type GeoLocation = { lat: number; long: number; info?: string };

export type AttachmentType = 'file' | 'note' | 'url' | 'json';
export interface Attachment {
  id: string;
  type: AttachmentType;
  label: string | null;
  value: string | null;
  active: boolean;
  createdat?: string | null;
  updatedat?: string | null;
}

export interface AttachmentInput {
  type: AttachmentType;
  label?: string;
  value: string;
  active?: boolean;
}

export interface Kunden {
  record_id: string;
  /** The API field. */
  created_at: string;
  updated_at: string | null;
  /** Alias of created_at, filled by the read helpers. The API sends
   *  snake_case only — reading `createdat` off a raw record yields
   *  undefined, which type-checks and then crashes at runtime. */
  createdat: string;
  updatedat: string | null;
  fields: {
    nachname?: string;
    email?: string;
    telefon?: string;
    strasse?: string;
    hausnummer?: string;
    plz?: string;
    ort?: string;
    vorname?: string;
  };
}

export interface Fahrzeuge {
  record_id: string;
  /** The API field. */
  created_at: string;
  updated_at: string | null;
  /** Alias of created_at, filled by the read helpers. The API sends
   *  snake_case only — reading `createdat` off a raw record yields
   *  undefined, which type-checks and then crashes at runtime. */
  createdat: string;
  updatedat: string | null;
  fields: {
    kennzeichen?: string;
    marke?: string;
    modell?: string;
    baujahr?: number;
    fin?: string;
    kilometerstand?: number;
    letzte_inspektion?: string; // Format: YYYY-MM-DD oder ISO String
    kunde?: string; // applookup -> URL zu 'Kunden' Record
  };
}

export interface Auftraege {
  record_id: string;
  /** The API field. */
  created_at: string;
  updated_at: string | null;
  /** Alias of created_at, filled by the read helpers. The API sends
   *  snake_case only — reading `createdat` off a raw record yields
   *  undefined, which type-checks and then crashes at runtime. */
  createdat: string;
  updatedat: string | null;
  fields: {
    auftragsnummer?: string;
    status?: LookupValue;
    arbeitsbeschreibung?: string;
    geplanter_termin?: string; // Format: YYYY-MM-DD oder ISO String
    fertigstellung?: string; // Format: YYYY-MM-DD oder ISO String
    bemerkungen?: string;
    kunde?: string; // applookup -> URL zu 'Kunden' Record
    fahrzeug?: string; // applookup -> URL zu 'Fahrzeuge' Record
  };
}

export interface Rechnungen {
  record_id: string;
  /** The API field. */
  created_at: string;
  updated_at: string | null;
  /** Alias of created_at, filled by the read helpers. The API sends
   *  snake_case only — reading `createdat` off a raw record yields
   *  undefined, which type-checks and then crashes at runtime. */
  createdat: string;
  updatedat: string | null;
  fields: {
    rechnungsnummer?: string;
    rechnungsdatum?: string; // Format: YYYY-MM-DD oder ISO String
    faelligkeitsdatum?: string; // Format: YYYY-MM-DD oder ISO String
    status?: LookupValue;
    nettobetrag?: number;
    mwst_satz?: LookupValue;
    bruttobetrag?: number;
    bemerkungen?: string;
    pdf_dokument?: string;
    kunde?: string; // applookup -> URL zu 'Kunden' Record
    auftrag?: string; // applookup -> URL zu 'Auftraege' Record
  };
}

export interface JahresinspektionPlanen {
  record_id: string;
  /** The API field. */
  created_at: string;
  updated_at: string | null;
  /** Alias of created_at, filled by the read helpers. The API sends
   *  snake_case only — reading `createdat` off a raw record yields
   *  undefined, which type-checks and then crashes at runtime. */
  createdat: string;
  updatedat: string | null;
  fields: {
    fahrzeug?: string; // applookup -> URL zu 'Fahrzeuge' Record
    wunschtermin?: string; // Format: YYYY-MM-DD oder ISO String
    zusatzhinweise?: string;
  };
}

export interface RechnungsPdfErstellen {
  record_id: string;
  /** The API field. */
  created_at: string;
  updated_at: string | null;
  /** Alias of created_at, filled by the read helpers. The API sends
   *  snake_case only — reading `createdat` off a raw record yields
   *  undefined, which type-checks and then crashes at runtime. */
  createdat: string;
  updatedat: string | null;
  fields: {
    rechnung?: string; // applookup -> URL zu 'Rechnungen' Record
    pdf_datei?: string;
    erstellt_am?: string; // Format: YYYY-MM-DD oder ISO String
    erstellt_von?: string;
    anmerkungen?: string;
  };
}

export const APP_IDS = {
  KUNDEN: '6a72fc9104c1cf3550884042',
  FAHRZEUGE: '6a72fc993d30ced0a588eec6',
  AUFTRAEGE: '6a72fc9acfc6520c66b0c8e0',
  RECHNUNGEN: '6a72fc9b3efc591b5983de85',
  JAHRESINSPEKTION_PLANEN: '6a72fc9cd001e32c63a8b8e6',
  RECHNUNGS_PDF_ERSTELLEN: '6a72fc9d02bd7545d5a9ee6b',
} as const;


export const LOOKUP_OPTIONS: Record<string, Record<string, {key: string, label: string}[]>> = {
  'auftraege': {
    status: [{ key: "offen", label: "Offen" }, { key: "in_bearbeitung", label: "In Bearbeitung" }, { key: "abgeschlossen", label: "Abgeschlossen" }, { key: "storniert", label: "Storniert" }],
  },
  'rechnungen': {
    status: [{ key: "offen", label: "Offen" }, { key: "bezahlt", label: "Bezahlt" }, { key: "ueberfaellig", label: "Überfällig" }, { key: "storniert", label: "Storniert" }],
    mwst_satz: [{ key: "mwst_19", label: "19 %" }, { key: "mwst_7", label: "7 %" }, { key: "mwst_0", label: "0 %" }],
  },
};

export const FIELD_TYPES: Record<string, Record<string, string>> = {
  'kunden': {
    'nachname': 'string/text',
    'email': 'string/email',
    'telefon': 'string/tel',
    'strasse': 'string/text',
    'hausnummer': 'string/text',
    'plz': 'string/text',
    'ort': 'string/text',
    'vorname': 'string/text',
  },
  'fahrzeuge': {
    'kennzeichen': 'string/text',
    'marke': 'string/text',
    'modell': 'string/text',
    'baujahr': 'number',
    'fin': 'string/text',
    'kilometerstand': 'number',
    'letzte_inspektion': 'date/date',
    'kunde': 'applookup/select',
  },
  'auftraege': {
    'auftragsnummer': 'string/text',
    'status': 'lookup/select',
    'arbeitsbeschreibung': 'string/textarea',
    'geplanter_termin': 'date/datetimeminute',
    'fertigstellung': 'date/date',
    'bemerkungen': 'string/textarea',
    'kunde': 'applookup/select',
    'fahrzeug': 'applookup/select',
  },
  'rechnungen': {
    'rechnungsnummer': 'string/text',
    'rechnungsdatum': 'date/date',
    'faelligkeitsdatum': 'date/date',
    'status': 'lookup/select',
    'nettobetrag': 'number',
    'mwst_satz': 'lookup/radio',
    'bruttobetrag': 'number',
    'bemerkungen': 'string/textarea',
    'pdf_dokument': 'file',
    'kunde': 'applookup/select',
    'auftrag': 'applookup/select',
  },
  'jahresinspektion_planen': {
    'fahrzeug': 'applookup/select',
    'wunschtermin': 'date/datetimeminute',
    'zusatzhinweise': 'string/textarea',
  },
  'rechnungs_pdf_erstellen': {
    'rechnung': 'applookup/select',
    'pdf_datei': 'file',
    'erstellt_am': 'date/date',
    'erstellt_von': 'string/text',
    'anmerkungen': 'string/textarea',
  },
};

export const HUB_TOPOLOGY: Record<string, { field: string; entity: string }[]> = {
  'kunden': [
    { field: 'kunde', entity: 'fahrzeuge' },
    { field: 'kunde', entity: 'auftraege' },
    { field: 'kunde', entity: 'rechnungen' },
  ],
};

type StripLookup<T> = {
  [K in keyof T]: T[K] extends LookupValue | undefined ? string | LookupValue | undefined
    : T[K] extends LookupValue[] | undefined ? string[] | LookupValue[] | undefined
    : T[K];
};

// Helper Types for creating new records (lookup fields as plain strings for API)
export type CreateKunden = StripLookup<Kunden['fields']>;
export type CreateFahrzeuge = StripLookup<Fahrzeuge['fields']>;
export type CreateAuftraege = StripLookup<Auftraege['fields']>;
export type CreateRechnungen = StripLookup<Rechnungen['fields']>;
export type CreateJahresinspektionPlanen = StripLookup<JahresinspektionPlanen['fields']>;
export type CreateRechnungsPdfErstellen = StripLookup<RechnungsPdfErstellen['fields']>;