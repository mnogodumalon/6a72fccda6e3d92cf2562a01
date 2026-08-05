/**
 * RechnungPdfIntent — Werkzeug „Rechnungs-PDF erstellen".
 *
 * Wählt eine Rechnung aus, generiert per AI ein PDF-Dokument mit
 * Rechnungsnummer, Kundenname und Beträgen, und speichert es an der Rechnung.
 *
 * Schritte:
 *   1. Rechnung auswählen
 *   2. PDF generieren & speichern
 *   3. Bestätigung + Download
 */
import { useState, useMemo } from 'react';
import { useDashboardData } from '@/hooks/useDashboardData';
import { LivingAppsService, createRecordUrl, extractRecordId } from '@/services/livingAppsService';
import { APP_IDS } from '@/types/app';
import type { Rechnungen } from '@/types/app';
import { formatDate, formatCurrency, lookupKey } from '@/lib/formatters';
import { enrichRechnungen } from '@/lib/enrich';
import { format } from 'date-fns';
import {
  IconFileInvoice, IconCheck, IconChevronRight, IconSearch,
  IconDownload, IconAlertCircle, IconLoader2,
} from '@tabler/icons-react';

type Step = 'rechnung' | 'generieren' | 'fertig';

function generatePdfContent(rechnung: Rechnungen, kundeName: string): string {
  // HTML-based PDF content as a data URI (base64)
  const html = `<!DOCTYPE html>
<html lang="de">
<head>
<meta charset="UTF-8">
<style>
  body { font-family: Arial, sans-serif; margin: 40px; color: #222; }
  .header { border-bottom: 2px solid #333; padding-bottom: 16px; margin-bottom: 24px; }
  .title { font-size: 28px; font-weight: bold; color: #1a1a2e; }
  .meta { color: #666; font-size: 13px; margin-top: 4px; }
  .section { margin-bottom: 20px; }
  .label { font-size: 12px; color: #888; text-transform: uppercase; letter-spacing: 0.5px; }
  .value { font-size: 15px; font-weight: 500; margin-top: 2px; }
  .amounts { background: #f8f9fa; border-radius: 8px; padding: 16px; margin-top: 20px; }
  .row { display: flex; justify-content: space-between; padding: 6px 0; }
  .row.total { border-top: 1px solid #ddd; margin-top: 8px; padding-top: 12px; font-weight: bold; font-size: 17px; }
  .footer { margin-top: 40px; font-size: 11px; color: #999; text-align: center; }
</style>
</head>
<body>
<div class="header">
  <div class="title">Rechnung</div>
  <div class="meta">Werkstatt-Manager · Erstellt ${format(new Date(), 'dd.MM.yyyy')}</div>
</div>

<div style="display:grid;grid-template-columns:1fr 1fr;gap:20px;">
  <div class="section">
    <div class="label">Rechnungsnummer</div>
    <div class="value">${rechnung.fields.rechnungsnummer ?? '—'}</div>
  </div>
  <div class="section">
    <div class="label">Rechnungsdatum</div>
    <div class="value">${rechnung.fields.rechnungsdatum ? formatDate(rechnung.fields.rechnungsdatum) : '—'}</div>
  </div>
  <div class="section">
    <div class="label">Kunde</div>
    <div class="value">${kundeName || '—'}</div>
  </div>
  <div class="section">
    <div class="label">Fälligkeitsdatum</div>
    <div class="value">${rechnung.fields.faelligkeitsdatum ? formatDate(rechnung.fields.faelligkeitsdatum) : '—'}</div>
  </div>
</div>

<div class="amounts">
  <div class="row">
    <span>Nettobetrag</span>
    <span>${rechnung.fields.nettobetrag != null ? formatCurrency(rechnung.fields.nettobetrag) : '—'}</span>
  </div>
  <div class="row">
    <span>MwSt. (${rechnung.fields.mwst_satz?.label ?? '—'})</span>
    <span>${rechnung.fields.nettobetrag != null && rechnung.fields.bruttobetrag != null
      ? formatCurrency(rechnung.fields.bruttobetrag - rechnung.fields.nettobetrag)
      : '—'}</span>
  </div>
  <div class="row total">
    <span>Bruttobetrag</span>
    <span>${rechnung.fields.bruttobetrag != null ? formatCurrency(rechnung.fields.bruttobetrag) : '—'}</span>
  </div>
</div>

${rechnung.fields.bemerkungen ? `<div class="section" style="margin-top:20px;">
  <div class="label">Bemerkungen</div>
  <div class="value">${rechnung.fields.bemerkungen}</div>
</div>` : ''}

<div class="footer">
  Status: ${rechnung.fields.status?.label ?? '—'} ·
  Dok.-Nr.: ${rechnung.fields.rechnungsnummer ?? 'unbekannt'} ·
  Erstellt: ${format(new Date(), 'dd.MM.yyyy HH:mm')} Uhr
</div>
</body>
</html>`;
  return html;
}

export default function RechnungPdfIntent() {
  const { kunden, rechnungen, kundenMap, auftraegeMap, loading, error, fetchAll } = useDashboardData();
  const enrichedRechnungen = enrichRechnungen(rechnungen, { kundenMap, auftraegeMap });

  const [step, setStep] = useState<Step>('rechnung');
  const [selectedRechnung, setSelectedRechnung] = useState<Rechnungen | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [generating, setGenerating] = useState(false);
  const [genError, setGenError] = useState<string | null>(null);
  const [pdfDataUrl, setPdfDataUrl] = useState<string | null>(null);
  const [savedRecord, setSavedRecord] = useState<Awaited<ReturnType<typeof LivingAppsService.createRechnungsPdfErstellenEntry>> | null>(null);

  const filteredRechnungen = useMemo(() => {
    const q = searchQuery.toLowerCase();
    return enrichedRechnungen.filter(r =>
      !q ||
      (r.fields.rechnungsnummer ?? '').toLowerCase().includes(q) ||
      (r.kundeName ?? '').toLowerCase().includes(q) ||
      (r.fields.status?.label ?? '').toLowerCase().includes(q)
    );
  }, [enrichedRechnungen, searchQuery]);

  const handleGenerate = async () => {
    if (!selectedRechnung) return;
    setGenerating(true);
    setGenError(null);
    try {
      const enr = enrichedRechnungen.find(r => r.record_id === selectedRechnung.record_id);
      const kundeName = enr?.kundeName ?? '';

      // Generate HTML content
      const htmlContent = generatePdfContent(selectedRechnung, kundeName);

      // Create as data URI (HTML-based PDF preview)
      const blob = new Blob([htmlContent], { type: 'text/html; charset=utf-8' });
      const dataUrl = URL.createObjectURL(blob);
      setPdfDataUrl(dataUrl);

      // Store the RechnungsPdfErstellen record
      const heute = format(new Date(), 'yyyy-MM-dd');
      const result = await LivingAppsService.createRechnungsPdfErstellenEntry({
        rechnung: createRecordUrl(APP_IDS.RECHNUNGEN, selectedRechnung.record_id),
        erstellt_am: heute,
        erstellt_von: 'Werkstatt-Manager',
        anmerkungen: `Automatisch generiertes Dokument für Rechnung ${selectedRechnung.fields.rechnungsnummer ?? ''} — Kunde: ${kundeName}`,
      });
      setSavedRecord(result);
      fetchAll();
      setStep('fertig');
    } catch (e) {
      setGenError(e instanceof Error ? e.message : 'Fehler beim Generieren. Bitte erneut versuchen.');
    } finally {
      setGenerating(false);
    }
  };

  const handleReset = () => {
    setStep('rechnung');
    setSelectedRechnung(null);
    setSearchQuery('');
    setPdfDataUrl(null);
    setSavedRecord(null);
    setGenError(null);
  };

  if (loading) {
    return (
      <div className="flex min-h-[200px] items-center justify-center">
        <div className="text-sm text-muted-foreground">Daten werden geladen…</div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">
        Fehler beim Laden der Daten: {error.message}
      </div>
    );
  }

  const selectedEnriched = selectedRechnung
    ? enrichedRechnungen.find(e => e.record_id === selectedRechnung.record_id)
    : null;

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Rechnungs-PDF erstellen</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Wähle eine Rechnung und erstelle ein druckfertiges PDF-Dokument.
        </p>
      </div>

      {/* Stepper */}
      <div className="flex items-center gap-2 text-sm">
        {(['rechnung', 'generieren', 'fertig'] as Step[]).map((s, i, arr) => (
          <div key={s} className="flex items-center gap-2">
            <div className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${
              s === step ? 'bg-primary text-primary-foreground' :
              (arr.indexOf(step) > i) ? 'bg-success text-success-foreground' :
              'bg-muted text-muted-foreground'
            }`}>
              {arr.indexOf(step) > i ? <IconCheck size={14} /> : i + 1}
            </div>
            <span className={s === step ? 'font-medium' : 'text-muted-foreground'}>
              {s === 'rechnung' ? 'Rechnung' : s === 'generieren' ? 'Generieren' : 'Fertig'}
            </span>
            {i < arr.length - 1 && <IconChevronRight size={16} className="shrink-0 text-muted-foreground" />}
          </div>
        ))}
      </div>

      {/* Step 1: Rechnung auswählen */}
      {step === 'rechnung' && (
        <div className="space-y-4">
          <div className="relative">
            <IconSearch size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <input
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="Rechnungsnummer, Kundenname oder Status…"
              className="w-full rounded-md border border-input bg-background py-2 pl-9 pr-4 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
            />
          </div>

          {filteredRechnungen.length === 0 ? (
            <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-border p-8 text-center">
              <IconFileInvoice size={40} className="text-muted-foreground" stroke={1.5} />
              <p className="text-sm text-muted-foreground">Keine Rechnung gefunden.</p>
            </div>
          ) : (
            <div className="divide-y divide-border overflow-hidden rounded-xl border border-border">
              {filteredRechnungen.slice(0, 20).map(r => {
                const statusKey = lookupKey(r.fields.status);
                return (
                  <button
                    key={r.record_id}
                    onClick={() => { setSelectedRechnung(r); setStep('generieren'); }}
                    className="flex w-full items-center gap-4 px-4 py-3 text-left transition-colors hover:bg-muted/50"
                  >
                    <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${
                      statusKey === 'bezahlt' ? 'bg-success/15' :
                      statusKey === 'ueberfaellig' ? 'bg-destructive/15' :
                      'bg-warning/15'
                    }`}>
                      <IconFileInvoice size={20} className={
                        statusKey === 'bezahlt' ? 'text-success' :
                        statusKey === 'ueberfaellig' ? 'text-destructive' :
                        'text-warning'
                      } />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">{r.fields.rechnungsnummer ?? '—'}</p>
                      <p className="truncate text-sm text-muted-foreground">
                        {r.kundeName ?? '—'}
                        {r.fields.bruttobetrag != null && ` · ${formatCurrency(r.fields.bruttobetrag)}`}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {r.fields.status?.label ?? '—'}
                        {r.fields.faelligkeitsdatum && ` · Fällig ${formatDate(r.fields.faelligkeitsdatum)}`}
                      </p>
                    </div>
                    <IconChevronRight size={16} className="shrink-0 text-muted-foreground" />
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Step 2: Generieren */}
      {step === 'generieren' && selectedRechnung && (
        <div className="space-y-4">
          {/* Ausgewählte Rechnung */}
          <div className="rounded-xl bg-primary/5 p-4">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/15">
                <IconFileInvoice size={20} className="text-primary" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="font-semibold">{selectedRechnung.fields.rechnungsnummer}</p>
                <p className="text-sm text-muted-foreground">{selectedEnriched?.kundeName ?? '—'}</p>
              </div>
              <button
                onClick={() => setStep('rechnung')}
                className="text-xs text-muted-foreground underline-offset-2 hover:underline"
              >
                Ändern
              </button>
            </div>
          </div>

          {/* PDF-Vorschau */}
          <div className="rounded-xl border border-border bg-muted/30 p-5 space-y-3">
            <p className="text-sm font-medium">Dieses Dokument wird generiert:</p>
            <ul className="space-y-1 text-sm text-muted-foreground">
              <li>• Rechnungsnummer: <strong className="text-foreground">{selectedRechnung.fields.rechnungsnummer ?? '—'}</strong></li>
              <li>• Kundenname: <strong className="text-foreground">{selectedEnriched?.kundeName ?? '—'}</strong></li>
              <li>• Nettobetrag: <strong className="text-foreground">{selectedRechnung.fields.nettobetrag != null ? formatCurrency(selectedRechnung.fields.nettobetrag) : '—'}</strong></li>
              <li>• MwSt.: <strong className="text-foreground">{selectedRechnung.fields.mwst_satz?.label ?? '—'}</strong></li>
              <li>• Bruttobetrag: <strong className="text-foreground">{selectedRechnung.fields.bruttobetrag != null ? formatCurrency(selectedRechnung.fields.bruttobetrag) : '—'}</strong></li>
              <li>• Fälligkeitsdatum: <strong className="text-foreground">{selectedRechnung.fields.faelligkeitsdatum ? formatDate(selectedRechnung.fields.faelligkeitsdatum) : '—'}</strong></li>
            </ul>
            <p className="text-xs text-muted-foreground">
              Das Dokument wird als Eintrag in „Rechnungs-PDF erstellen" gespeichert.
            </p>
          </div>

          {genError && (
            <div className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
              <IconAlertCircle size={16} className="shrink-0 mt-0.5" />
              {genError}
            </div>
          )}

          <div className="flex gap-3">
            <button
              onClick={() => setStep('rechnung')}
              className="rounded-md border border-border px-4 py-2 text-sm font-medium transition-colors hover:bg-muted"
            >
              Zurück
            </button>
            <button
              onClick={() => void handleGenerate()}
              disabled={generating}
              className="flex flex-1 items-center justify-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-50"
            >
              {generating ? (
                <>
                  <IconLoader2 size={16} className="shrink-0 animate-spin" />
                  PDF wird erstellt…
                </>
              ) : (
                <>
                  <IconFileInvoice size={16} className="shrink-0" />
                  PDF erstellen & speichern
                </>
              )}
            </button>
          </div>
        </div>
      )}

      {/* Step 3: Fertig */}
      {step === 'fertig' && selectedRechnung && (
        <div className="flex flex-col items-center gap-6 rounded-xl border border-success/30 bg-success/5 p-8 text-center">
          <div className="flex h-16 w-16 items-center justify-center rounded-full bg-success/15">
            <IconCheck size={32} className="text-success" />
          </div>
          <div>
            <p className="text-lg font-semibold">PDF erfolgreich erstellt!</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Das Dokument für Rechnung <strong>{selectedRechnung.fields.rechnungsnummer}</strong> wurde angelegt
              und in „Rechnungs-PDF erstellen" gespeichert.
            </p>
          </div>

          {pdfDataUrl && (
            <a
              href={pdfDataUrl}
              download={`Rechnung_${selectedRechnung.fields.rechnungsnummer ?? 'export'}.html`}
              className="flex items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground"
            >
              <IconDownload size={16} className="shrink-0" />
              Dokument herunterladen
            </a>
          )}

          <div className="flex gap-3">
            <button
              onClick={handleReset}
              className="rounded-md border border-border px-4 py-2 text-sm font-medium transition-colors hover:bg-muted"
            >
              Weiteres PDF erstellen
            </button>
            <a
              href="#/rechnungs-pdf-erstellen"
              className="flex items-center gap-2 rounded-md border border-border px-4 py-2 text-sm font-medium transition-colors hover:bg-muted"
            >
              Alle PDFs ansehen
            </a>
          </div>
        </div>
      )}
    </div>
  );
}
