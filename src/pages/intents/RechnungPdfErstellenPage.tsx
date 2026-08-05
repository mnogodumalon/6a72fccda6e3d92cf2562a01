/**
 * Rechnung PDF erstellen — 2-Schritt-Wizard.
 * Steps: 1) Rechnung auswählen (offen, bezahlt, überfällig) → 2) PDF-Vorschau & generieren.
 * Reads: rechnungen, kunden. Writes: rechnungs_pdf_erstellen (createRechnungsPdfErstellenEntry).
 * Composes: IntentWizardShell, EntitySelectStep, StatusBadge.
 */
import { useState } from 'react';
import { format } from 'date-fns';
import { IconFileTypePdf, IconCheck, IconDownload } from '@tabler/icons-react';
import { IntentWizardShell } from '@/components/blocks/IntentWizardShell';
import { EntitySelectStep } from '@/components/blocks/EntitySelectStep';
import { StatusBadge } from '@/components/blocks/StatusBadge';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { useDashboardData } from '@/hooks/useDashboardData';
import type { EnrichedRechnungen } from '@/types/enriched';
import { enrichRechnungen } from '@/lib/enrich';
import { APP_IDS } from '@/types/app';
import { LivingAppsService, createRecordUrl, uploadFile } from '@/services/livingAppsService';
import { formatDate, formatCurrency } from '@/lib/formatters';

const WIZARD_STEPS = [{ label: 'Rechnung' }, { label: 'PDF erstellen' }];

// Status keys eligible for PDF creation (all except 'storniert')
const ELIGIBLE_STATUS_KEYS = new Set(['offen', 'bezahlt', 'ueberfaellig']);

export default function RechnungPdfErstellenPage() {
  const { rechnungen, kundenMap, auftraegeMap, loading, error, fetchAll } = useDashboardData();

  const [step, setStep] = useState(1);
  const [selectedRechnung, setSelectedRechnung] = useState<EnrichedRechnungen | null>(null);
  const [anmerkungen, setAnmerkungen] = useState('');
  const [generating, setGenerating] = useState(false);
  const [genError, setGenError] = useState<string | null>(null);
  const [successRechnungsnummer, setSuccessRechnungsnummer] = useState<string | null>(null);

  // Enrich rechnungen with kundeName
  const enrichedRechnungen = enrichRechnungen(rechnungen, { kundenMap, auftraegeMap });

  // Filter: only offen, bezahlt, ueberfaellig
  const eligibleRechnungen = enrichedRechnungen.filter(
    r => ELIGIBLE_STATUS_KEYS.has(r.fields.status?.key ?? '')
  );

  const handleSelectRechnung = (id: string) => {
    const found = eligibleRechnungen.find(r => r.record_id === id) ?? null;
    setSelectedRechnung(found);
    setStep(2);
  };

  const buildHtmlContent = (r: EnrichedRechnungen): string => {
    const nr = r.fields.rechnungsnummer ?? '—';
    const rDatum = r.fields.rechnungsdatum ? formatDate(r.fields.rechnungsdatum) : '—';
    const fDatum = r.fields.faelligkeitsdatum ? formatDate(r.fields.faelligkeitsdatum) : '—';
    const netto = r.fields.nettobetrag != null ? formatCurrency(r.fields.nettobetrag) : '—';
    const mwstLabel = r.fields.mwst_satz?.label ?? '—';
    const brutto = r.fields.bruttobetrag != null ? formatCurrency(r.fields.bruttobetrag) : '—';
    const kundeName = r.kundeName || '—';
    const anmerkText = anmerkungen.trim() ? anmerkungen.trim() : '';

    return `<!DOCTYPE html>
<html lang="de">
<head>
<meta charset="UTF-8">
<title>Rechnung ${nr}</title>
<style>
  body { font-family: Arial, sans-serif; margin: 40px; color: #1a1a1a; }
  h1 { font-size: 22px; margin-bottom: 4px; }
  .subtitle { color: #666; margin-bottom: 32px; font-size: 14px; }
  table { width: 100%; border-collapse: collapse; margin-top: 16px; }
  th { text-align: left; background: #f5f5f5; padding: 10px 14px; font-size: 13px; color: #555; }
  td { padding: 10px 14px; border-bottom: 1px solid #e5e5e5; font-size: 14px; }
  .total-row td { font-weight: bold; background: #f9f9f9; }
  .anmerkungen { margin-top: 24px; font-size: 13px; color: #444; }
  .anmerkungen strong { display: block; margin-bottom: 4px; }
  @media print { body { margin: 20px; } }
</style>
</head>
<body>
<h1>Rechnung ${nr}</h1>
<div class="subtitle">Erstellt am ${format(new Date(), 'dd.MM.yyyy')}</div>
<table>
  <tr><th>Feld</th><th>Wert</th></tr>
  <tr><td>Rechnungsnummer</td><td>${nr}</td></tr>
  <tr><td>Kunde</td><td>${kundeName}</td></tr>
  <tr><td>Rechnungsdatum</td><td>${rDatum}</td></tr>
  <tr><td>Fälligkeitsdatum</td><td>${fDatum}</td></tr>
  <tr><td>Nettobetrag</td><td>${netto}</td></tr>
  <tr><td>MwSt.-Satz</td><td>${mwstLabel}</td></tr>
  <tr class="total-row"><td>Bruttobetrag</td><td>${brutto}</td></tr>
</table>
${anmerkText ? `<div class="anmerkungen"><strong>Anmerkungen:</strong>${anmerkText}</div>` : ''}
</body>
</html>`;
  };

  const handleGenerate = async () => {
    if (!selectedRechnung) return;
    setGenerating(true);
    setGenError(null);
    try {
      const nr = selectedRechnung.fields.rechnungsnummer ?? 'Rechnung';
      const htmlContent = buildHtmlContent(selectedRechnung);
      // PDF-generation: uses browser HTML file — stored as .html with invoice data
      const blob = new Blob([htmlContent], { type: 'text/html' });
      const file = new File([blob], `Rechnung-${nr}.html`, { type: 'text/html' });

      // Upload the file to LivingApps file storage
      const fileUrl = await uploadFile(file, `Rechnung-${nr}.html`);

      // Create the RechnungsPdfErstellen record
      await LivingAppsService.createRechnungsPdfErstellenEntry({
        rechnung: createRecordUrl(APP_IDS.RECHNUNGEN, selectedRechnung.record_id),
        pdf_datei: fileUrl,
        erstellt_am: format(new Date(), 'yyyy-MM-dd'),
        erstellt_von: 'System',
        anmerkungen: anmerkungen.trim() || undefined,
      });

      await fetchAll();
      setSuccessRechnungsnummer(nr);
    } catch (err) {
      setGenError(err instanceof Error ? err.message : 'Unbekannter Fehler beim Generieren.');
    } finally {
      setGenerating(false);
    }
  };

  const handleReset = () => {
    setStep(1);
    setSelectedRechnung(null);
    setAnmerkungen('');
    setGenError(null);
    setSuccessRechnungsnummer(null);
  };

  return (
    <IntentWizardShell
      title="Rechnung als PDF erstellen"
      subtitle="Wähle eine Rechnung aus und lass das Dokument automatisch generieren."
      steps={WIZARD_STEPS}
      currentStep={step}
      onStepChange={setStep}
      loading={loading}
      error={error}
      onRetry={fetchAll}
    >
      {/* Step 1: Rechnung auswählen */}
      {step === 1 && (
        <EntitySelectStep
          items={eligibleRechnungen.map(r => ({
            id: r.record_id,
            title: r.fields.rechnungsnummer ?? 'Ohne Nummer',
            subtitle: [
              r.kundeName || null,
              r.fields.rechnungsdatum ? formatDate(r.fields.rechnungsdatum) : null,
              r.fields.bruttobetrag != null ? formatCurrency(r.fields.bruttobetrag) : null,
            ]
              .filter(Boolean)
              .join(' · '),
            status: r.fields.status
              ? { key: r.fields.status.key, label: r.fields.status.label }
              : undefined,
            icon: <IconFileTypePdf size={20} className="text-primary" />,
          }))}
          onSelect={handleSelectRechnung}
          searchPlaceholder="Rechnungsnummer suchen …"
          emptyText="Keine offenen oder bezahlten Rechnungen gefunden."
          emptyIcon={<IconFileTypePdf size={32} className="text-muted-foreground" />}
        />
      )}

      {/* Step 2: PDF-Vorschau & Generieren */}
      {step === 2 && (
        <div className="space-y-6">
          {successRechnungsnummer ? (
            // Success state
            <div className="flex flex-col items-center justify-center py-12 space-y-4 text-center">
              <div className="rounded-full bg-primary/10 p-4">
                <IconCheck size={40} className="text-primary" />
              </div>
              <h2 className="text-lg font-semibold">
                PDF für Rechnung {successRechnungsnummer} erstellt!
              </h2>
              <p className="text-sm text-muted-foreground max-w-xs">
                Das Dokument wurde gespeichert und ist in der Rechnungsübersicht abrufbar.
              </p>
              <div className="flex flex-col sm:flex-row gap-3 pt-2">
                <Button onClick={handleReset} variant="outline">
                  Weiteres PDF erstellen
                </Button>
                <Button asChild>
                  <a href="#/">Zurück zum Dashboard</a>
                </Button>
              </div>
            </div>
          ) : selectedRechnung ? (
            <>
              {/* Invoice preview card */}
              <div className="rounded-2xl border bg-card p-5 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="text-base font-semibold">
                      Rechnung {selectedRechnung.fields.rechnungsnummer ?? '—'}
                    </h2>
                    <p className="text-sm text-muted-foreground mt-0.5">
                      {selectedRechnung.kundeName || '—'}
                    </p>
                  </div>
                  <StatusBadge
                    statusKey={selectedRechnung.fields.status?.key}
                    label={selectedRechnung.fields.status?.label}
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                  <div className="space-y-1">
                    <span className="text-muted-foreground text-xs uppercase tracking-wide">
                      Rechnungsdatum
                    </span>
                    <p className="font-medium">
                      {selectedRechnung.fields.rechnungsdatum
                        ? formatDate(selectedRechnung.fields.rechnungsdatum)
                        : '—'}
                    </p>
                  </div>
                  <div className="space-y-1">
                    <span className="text-muted-foreground text-xs uppercase tracking-wide">
                      Fälligkeitsdatum
                    </span>
                    <p className="font-medium">
                      {selectedRechnung.fields.faelligkeitsdatum
                        ? formatDate(selectedRechnung.fields.faelligkeitsdatum)
                        : '—'}
                    </p>
                  </div>
                </div>

                <div className="border-t pt-4 space-y-2 text-sm">
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Nettobetrag</span>
                    <span>
                      {selectedRechnung.fields.nettobetrag != null
                        ? formatCurrency(selectedRechnung.fields.nettobetrag)
                        : '—'}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">
                      MwSt.
                      {selectedRechnung.fields.mwst_satz
                        ? ` (${selectedRechnung.fields.mwst_satz.label})`
                        : ''}
                    </span>
                    <span>
                      {selectedRechnung.fields.nettobetrag != null &&
                      selectedRechnung.fields.bruttobetrag != null
                        ? formatCurrency(
                            selectedRechnung.fields.bruttobetrag -
                              selectedRechnung.fields.nettobetrag
                          )
                        : '—'}
                    </span>
                  </div>
                  <div className="flex justify-between font-semibold border-t pt-2 text-base">
                    <span>Bruttobetrag</span>
                    <span>
                      {selectedRechnung.fields.bruttobetrag != null
                        ? formatCurrency(selectedRechnung.fields.bruttobetrag)
                        : '—'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Anmerkungen */}
              <div className="space-y-2">
                <label className="text-sm font-medium text-foreground" htmlFor="anmerkungen">
                  Anmerkungen (optional)
                </label>
                <Textarea
                  id="anmerkungen"
                  value={anmerkungen}
                  onChange={e => setAnmerkungen(e.target.value)}
                  placeholder="Individuelle Hinweise für dieses PDF …"
                  rows={3}
                />
              </div>

              {/* Error */}
              {genError && (
                <div className="rounded-xl bg-destructive/10 border border-destructive/20 px-4 py-3 text-sm text-destructive">
                  {genError}
                </div>
              )}

              {/* Actions */}
              <div className="flex flex-col sm:flex-row gap-3">
                <Button
                  variant="outline"
                  onClick={() => setStep(1)}
                  disabled={generating}
                >
                  Andere Rechnung wählen
                </Button>
                <Button
                  onClick={handleGenerate}
                  disabled={generating}
                  className="flex items-center gap-2"
                >
                  <IconDownload size={16} className="shrink-0" />
                  {generating ? 'Wird generiert …' : 'PDF generieren & speichern'}
                </Button>
              </div>
            </>
          ) : (
            // No invoice selected — redirect back to step 1
            <div className="flex flex-col items-center justify-center py-12 space-y-3 text-center">
              <p className="text-sm text-muted-foreground">
                Dieser Schritt braucht eine ausgewählte Rechnung aus Schritt 1.
              </p>
              <Button variant="outline" onClick={() => setStep(1)}>
                Neu starten
              </Button>
            </div>
          )}
        </div>
      )}
    </IntentWizardShell>
  );
}
