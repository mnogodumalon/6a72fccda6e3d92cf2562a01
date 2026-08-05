/**
 * intents.ts — registry of intent workflow pages (Phase 2).
 *
 * The intents orchestrator REGISTERS every page it creates here; the sidebar
 * section (IntentsNav) renders automatically from this list — no Layout edit
 * needed. Keep `path` identical to the route added in App.tsx's
 * `<custom:routes>` block.
 *
 * ONLY write inside the marker blocks — everything outside is scaffold and is
 * overwritten on the next /build/update.
 *
 *   <custom:intent-imports>
 *   import { IconCalendarPlus } from '@tabler/icons-react';
 *   </custom:intent-imports>
 *   …
 *   <custom:intents>
 *   { path: '/intents/neue-buchung', label: 'Neue Buchung', icon: IconCalendarPlus, description: 'Buchung in 3 Schritten anlegen' },
 *   </custom:intents>
 */
import type { ComponentType } from 'react';

// <custom:intent-imports>
import { IconCalendarCheck, IconFileText, IconCalendarPlus, IconFileInvoice } from '@tabler/icons-react';
// </custom:intent-imports>

export interface IntentLink {
  /** Route path as wired in App.tsx (HashRouter), e.g. '/intents/neue-buchung'. */
  path: string;
  /** Short label shown in the sidebar (German, 1–3 words). */
  label: string;
  /** Tabler icon COMPONENT reference (not rendered JSX), e.g. IconCalendarPlus. */
  icon?: ComponentType<{ size?: number | string; className?: string; stroke?: number | string }>;
  /** One-line purpose — shown as tooltip. */
  description?: string;
}

export const INTENTS: IntentLink[] = [
  // <custom:intents>
  { path: '/intents/jahresinspektion', label: 'Jahresinspektion', icon: IconCalendarCheck, description: 'Jahresinspektion in 2 Schritten planen' },
  { path: '/intents/rechnung-pdf', label: 'Rechnungs-PDF', icon: IconFileText, description: 'Rechnung als PDF-Dokument erstellen' },
  { path: '/intents/jahresinspektion-planen', label: 'Jahresinspektion planen', icon: IconCalendarPlus, description: 'Fahrzeug wählen und Jahresinspektion mit Auftrag anlegen' },
  { path: '/intents/rechnung-pdf-erstellen', label: 'Rechnung als PDF', icon: IconFileInvoice, description: 'Rechnung auswaehlen und als PDF-Eintrag speichern' },
  // </custom:intents>
];

/**
 * True only in the Phase-1 deploy bundle (the service flips it): the sidebar
 * then shows ghost rows ("werden erstellt…") until Phase 2 registers the real
 * pages and sets this back to false. Lives OUTSIDE the custom markers on
 * purpose — a scaffold update resets it to false (self-healing if Phase 2
 * never ran).
 */
export const INTENTS_PENDING = false;
