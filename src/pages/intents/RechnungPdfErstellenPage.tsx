/**
 * Rechnung PDF erstellen — 2-Schritt-Wizard.
 * Steps: 1) Rechnung auswählen (offen/überfällig) → 2) PDF-Details erfassen & RechnungsPdfErstellen anlegen.
 * Reads: rechnungen, kunden, auftraege. Writes: rechnungsPdfErstellen (createRechnungsPdfErstellenEntry).
 * Composes: IntentWizardShell, EntitySelectStep, StatusBadge.
 */

import { useState } from 'react';
import { format } from 'date-fns';
import { IconFileTypePdf, IconCircleCheck } from '@tabler/icons-react';

import { IntentWizardShell } from '@/components/blocks/IntentWizardShell';
import { EntitySelectStep } from '@/components/blocks/EntitySelectStep';
import { StatusBadge } from '@/components/blocks/StatusBadge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';

import { useDashboardData } from '@/hooks/useDashboardData';
import { enrichRechnungen } from '@/lib/enrich';
import { formatDate, formatCurrency, lookupKey } from '@/lib/formatters';
import { LivingAppsService, createRecordUrl } from '@/services/livingAppsService';
import { APP_IDS } from '@/types/app';
import type { EnrichedRechnungen } from '@/types/enriched';

const WIZARD_STEPS = [
  { label: 'Rechnung wählen' },
  { label: 'PDF hochladen' },
  { label: 'Fertig' },
];

export default function RechnungPdfErstellenPage() {
  const { rechnungen, kundenMap, auftraegeMap, loading, error, fetchAll } = useDashboardData();

  const [step, setStep] = useState(1);
  const [selectedRechnung, setSelectedRechnung] = useState<EnrichedRechnungen | null>(null);

  // Step 2 form state
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [erstelltVon, setErstelltVon] = useState('');
  const [anmerkungen, setAnmerkungen] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  // Step 3 / success state
  const [createdId, setCreatedId] = useState<string | null>(null);

  const enrichedRechnungen = enrichRechnungen(rechnungen, { kundenMap, auftraegeMap });

  const eligibleRechnungen = enrichedRechnungen.filter(r => {
    const key = lookupKey(r.fields.status);
    return key === 'offen' || key === 'ueberfaellig';
  });

  const handleSelectRechnung = (id: string) => {
    const found = enrichedRechnungen.find(r => r.record_id === id);
    if (found) {
      setSelectedRechnung(found);
      setStep(2);
    }
  };

  const handleSubmit = async () => {
    if (!selectedRechnung || !pdfFile) return;

    // Idempotency guard: if already created, skip the create
    let pid = createdId;
    if (!pid) {
      setIsSubmitting(true);
      setSubmitError(null);
      try {
        const result = await LivingAppsService.createRechnungsPdfErstellenEntry({
          rechnung: createRecordUrl(APP_IDS.RECHNUNGEN, selectedRechnung.record_id),
          pdf_datei: pdfFile as unknown as string,
          erstellt_am: format(new Date(), 'yyyy-MM-dd'),
          erstellt_von: erstelltVon || undefined,
          anmerkungen: anmerkungen || undefined,
        });
        pid = result.record_id;
        setCreatedId(pid);
        await fetchAll();
        setStep(3);
      } catch (err) {
        setSubmitError(err instanceof Error ? err.message : 'Ein Fehler ist aufgetreten. Bitte erneut versuchen.');
      } finally {
        setIsSubmitting(false);
      }
    } else {
      setStep(3);
    }
  };

  const handleReset = () => {
    setStep(1);
    setSelectedRechnung(null);
    setPdfFile(null);
    setErstelltVon('');
    setAnmerkungen('');
    setSubmitError(null);
    setCreatedId(null);
  };

  return (
    <IntentWizardShell
      title="Rechnung PDF erstellen"
      subtitle="PDF-Dokument zu einer Rechnung hochladen und dokumentieren"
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
            title: r.fields.rechnungsnummer ?? `Rechnung ${r.record_id.slice(-6)}`,
            subtitle: [
              r.kundeName || 'Kein Kunde',
              r.fields.rechnungsdatum ? formatDate(r.fields.rechnungsdatum) : undefined,
            ].filter(Boolean).join(' · '),
            status: r.fields.status
              ? { key: r.fields.status.key, label: r.fields.status.label }
              : undefined,
            stats: [
              { label: 'Brutto', value: r.fields.bruttobetrag != null ? formatCurrency(r.fields.bruttobetrag) : '—' },
            ],
            icon: <IconFileTypePdf size={20} className="text-primary" />,
          }))}
          onSelect={handleSelectRechnung}
          searchPlaceholder="Rechnungsnummer oder Kunde suchen …"
          emptyText="Keine offenen oder überfälligen Rechnungen vorhanden."
        />
      )}

      {/* Step 2: PDF-Details & Bestätigung */}
      {step === 2 && (
        selectedRechnung ? (
          <div className="space-y-6">
            {/* Rechnungsdetails Zusammenfassung */}
            <div className="rounded-2xl border bg-card p-5 space-y-4">
              <h3 className="font-semibold text-foreground">Gewählte Rechnung</h3>
              <div className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm">
                <div>
                  <p className="text-muted-foreground">Rechnungsnummer</p>
                  <p className="font-medium">{selectedRechnung.fields.rechnungsnummer ?? '—'}</p>
                </div>
                <div>
                  <p className="text-muted-foreground">Kunde</p>
                  <p className="font-medium">{selectedRechnung.kundeName || '—'}</p>
                </div>
                <div>
                  <p className="text-muted-foreground">Rechnungsdatum</p>
                  <p className="font-medium">
                    {selectedRechnung.fields.rechnungsdatum ? formatDate(selectedRechnung.fields.rechnungsdatum) : '—'}
                  </p>
                </div>
                <div>
                  <p className="text-muted-foreground">Fälligkeitsdatum</p>
                  <p className="font-medium">
                    {selectedRechnung.fields.faelligkeitsdatum ? formatDate(selectedRechnung.fields.faelligkeitsdatum) : '—'}
                  </p>
                </div>
                <div>
                  <p className="text-muted-foreground">Nettobetrag</p>
                  <p className="font-medium">
                    {selectedRechnung.fields.nettobetrag != null ? formatCurrency(selectedRechnung.fields.nettobetrag) : '—'}
                  </p>
                </div>
                <div>
                  <p className="text-muted-foreground">MwSt.</p>
                  <p className="font-medium">{selectedRechnung.fields.mwst_satz?.label ?? '—'}</p>
                </div>
                <div>
                  <p className="text-muted-foreground">Bruttobetrag</p>
                  <p className="font-medium font-semibold text-primary">
                    {selectedRechnung.fields.bruttobetrag != null ? formatCurrency(selectedRechnung.fields.bruttobetrag) : '—'}
                  </p>
                </div>
                <div>
                  <p className="text-muted-foreground">Status</p>
                  <StatusBadge
                    statusKey={selectedRechnung.fields.status?.key}
                    label={selectedRechnung.fields.status?.label}
                  />
                </div>
              </div>
            </div>

            {/* PDF Upload Formular */}
            <div className="rounded-2xl border bg-card p-5 space-y-4">
              <h3 className="font-semibold text-foreground">PDF hochladen</h3>

              <div className="space-y-2">
                <Label htmlFor="pdf_datei">
                  PDF-Datei <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="pdf_datei"
                  type="file"
                  accept=".pdf"
                  onChange={e => setPdfFile(e.target.files?.[0] ?? null)}
                  className="cursor-pointer"
                />
                {!pdfFile && (
                  <p className="text-xs text-muted-foreground">Nur PDF-Dateien werden akzeptiert.</p>
                )}
                {pdfFile && (
                  <p className="text-xs text-green-600">Datei ausgewählt: {pdfFile.name}</p>
                )}
              </div>

              <div className="space-y-2">
                <Label htmlFor="erstellt_von">Erstellt von (optional)</Label>
                <Input
                  id="erstellt_von"
                  type="text"
                  value={erstelltVon}
                  onChange={e => setErstelltVon(e.target.value)}
                  placeholder="Name des Mitarbeiters"
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="anmerkungen">Anmerkungen (optional)</Label>
                <Textarea
                  id="anmerkungen"
                  value={anmerkungen}
                  onChange={e => setAnmerkungen(e.target.value)}
                  placeholder="Weitere Hinweise zum PDF …"
                  rows={3}
                />
              </div>

              {submitError && (
                <p className="text-sm text-destructive rounded-lg bg-destructive/10 px-3 py-2">{submitError}</p>
              )}

              <div className="flex gap-3 pt-2">
                <Button
                  variant="outline"
                  onClick={() => setStep(1)}
                  disabled={isSubmitting}
                >
                  Zurück
                </Button>
                <Button
                  onClick={handleSubmit}
                  disabled={!pdfFile || isSubmitting}
                  className="flex-1"
                >
                  {isSubmitting ? 'Wird gespeichert …' : 'PDF dokumentieren'}
                </Button>
              </div>
            </div>
          </div>
        ) : (
          <div className="text-center py-12 space-y-3">
            <p className="text-sm text-muted-foreground">Dieser Schritt braucht die Auswahl aus Schritt 1.</p>
            <Button variant="outline" onClick={() => setStep(1)}>Neu starten</Button>
          </div>
        )
      )}

      {/* Step 3: Erfolg */}
      {step === 3 && (
        createdId ? (
          <div className="flex flex-col items-center text-center py-12 space-y-6">
            <div className="rounded-full bg-green-100 p-4">
              <IconCircleCheck size={48} className="text-green-600" stroke={1.5} />
            </div>
            <div className="space-y-2">
              <h2 className="text-xl font-semibold">PDF erfolgreich gespeichert!</h2>
              <p className="text-muted-foreground max-w-sm">
                Das PDF zur Rechnung{' '}
                <span className="font-medium text-foreground">
                  {selectedRechnung?.fields.rechnungsnummer ?? ''}
                </span>{' '}
                wurde dokumentiert und gespeichert.
              </p>
            </div>
            <div className="flex flex-col sm:flex-row gap-3">
              <Button onClick={handleReset} variant="outline">
                Weiteres PDF erstellen
              </Button>
              <a href="#/">
                <Button>Zurück zum Dashboard</Button>
              </a>
            </div>
          </div>
        ) : (
          <div className="text-center py-12 space-y-3">
            <p className="text-sm text-muted-foreground">Dieser Schritt braucht die Aktion aus Schritt 2.</p>
            <Button variant="outline" onClick={() => setStep(2)}>Zurück zu Schritt 2</Button>
          </div>
        )
      )}
    </IntentWizardShell>
  );
}
