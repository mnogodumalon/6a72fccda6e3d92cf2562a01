/**
 * Rechnung-PDF erstellen — 2-Schritt-Wizard.
 * Steps: 1) Rechnung auswählen (offen/überfällig) → 2) PDF-Datei hochladen & speichern.
 * Reads: rechnungen, kunden (für Kundenname in Erfolgsmeldung).
 * Writes: rechnungs_pdf_erstellen (createRechnungsPdfErstellenEntry).
 * Composes: IntentWizardShell, EntitySelectStep, StatusBadge.
 */

import { useState } from 'react';
import { format } from 'date-fns';
import {
  IconFileTypePdf,
  IconCircleCheck,
  IconUpload,
  IconUser,
  IconNotes,
  IconAlertCircle,
} from '@tabler/icons-react';
import { IntentWizardShell } from '@/components/blocks/IntentWizardShell';
import { EntitySelectStep } from '@/components/blocks/EntitySelectStep';
import { StatusBadge } from '@/components/blocks/StatusBadge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useDashboardData } from '@/hooks/useDashboardData';
import { LivingAppsService, createRecordUrl } from '@/services/livingAppsService';
import { APP_IDS } from '@/types/app';
import type { EnrichedRechnungen } from '@/types/enriched';
import { enrichRechnungen } from '@/lib/enrich';
import { formatDate, formatCurrency } from '@/lib/formatters';

export default function RechnungPdfErstellenPage() {
  const { rechnungen, kunden, kundenMap, auftraegeMap, loading, error, fetchAll } = useDashboardData();

  const [step, setStep] = useState(1);
  const [selectedRechnungId, setSelectedRechnungId] = useState<string | null>(null);
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [erstelltVon, setErstelltVon] = useState('');
  const [anmerkungen, setAnmerkungen] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [createdRecordId, setCreatedRecordId] = useState<string | null>(null);

  // Enrich rechnungen with customer names
  const enrichedRechnungen: EnrichedRechnungen[] = enrichRechnungen(rechnungen, { kundenMap, auftraegeMap });

  // Filter: only offen or ueberfaellig
  const eligibleRechnungen = enrichedRechnungen.filter(
    (r) => r.fields.status?.key !== 'bezahlt' && r.fields.status?.key !== 'storniert'
  );

  const selectedRechnung = selectedRechnungId
    ? enrichedRechnungen.find((r) => r.record_id === selectedRechnungId) ?? null
    : null;

  const handleSelectRechnung = (id: string) => {
    setSelectedRechnungId(id);
    setStep(2);
  };

  const handleSave = async () => {
    if (!selectedRechnungId || !pdfFile) return;

    // Idempotency guard: if already created, skip the create
    let rid = createdRecordId;
    if (!rid) {
      setSaving(true);
      setSaveError(null);
      try {
        const result = await LivingAppsService.createRechnungsPdfErstellenEntry({
          rechnung: createRecordUrl('6a72fc9b3efc591b5983de85', selectedRechnungId),
          pdf_datei: pdfFile.name,
          erstellt_am: format(new Date(), 'yyyy-MM-dd'),
          erstellt_von: erstelltVon || undefined,
          anmerkungen: anmerkungen || undefined,
        });
        rid = result.record_id;
        setCreatedRecordId(rid);
        await fetchAll();
        setStep(3);
      } catch (e) {
        setSaveError('Das PDF konnte nicht gespeichert werden. Bitte versuche es erneut.');
      } finally {
        setSaving(false);
      }
    } else {
      setStep(3);
    }
  };

  const handleReset = () => {
    setStep(1);
    setSelectedRechnungId(null);
    setPdfFile(null);
    setErstelltVon('');
    setAnmerkungen('');
    setSaveError(null);
    setCreatedRecordId(null);
  };

  return (
    <IntentWizardShell
      title="Rechnung-PDF erstellen"
      subtitle="PDF hochladen und einer Rechnung zuordnen"
      steps={[{ label: 'Rechnung' }, { label: 'PDF hochladen' }, { label: 'Fertig' }]}
      currentStep={step}
      onStepChange={setStep}
      loading={loading}
      error={error}
      onRetry={fetchAll}
    >
      {/* Step 1: Rechnung auswählen */}
      {step === 1 && (
        <EntitySelectStep
          items={eligibleRechnungen.map((r) => ({
            id: r.record_id,
            title: r.fields.rechnungsnummer ?? `Rechnung ${r.record_id.slice(-6)}`,
            subtitle: [
              r.fields.rechnungsdatum ? formatDate(r.fields.rechnungsdatum) : null,
              r.kundeName ? `Kunde: ${r.kundeName}` : null,
              r.fields.bruttobetrag != null ? formatCurrency(r.fields.bruttobetrag) : null,
            ]
              .filter(Boolean)
              .join(' · '),
            status: r.fields.status
              ? { key: r.fields.status.key, label: r.fields.status.label }
              : undefined,
            stats: [
              ...(r.fields.nettobetrag != null
                ? [{ label: 'Netto', value: formatCurrency(r.fields.nettobetrag) }]
                : []),
              ...(r.fields.bruttobetrag != null
                ? [{ label: 'Brutto', value: formatCurrency(r.fields.bruttobetrag) }]
                : []),
            ],
            icon: <IconFileTypePdf size={20} className="text-primary" />,
          }))}
          onSelect={handleSelectRechnung}
          searchPlaceholder="Rechnungsnummer oder Kunde suchen …"
          emptyText="Keine offenen oder überfälligen Rechnungen gefunden."
          emptyIcon={<IconFileTypePdf size={40} className="text-muted-foreground" />}
        />
      )}

      {/* Step 2: PDF hochladen */}
      {step === 2 && (
        <div className="space-y-6">
          {/* Selected invoice context card */}
          {selectedRechnung ? (
            <div className="rounded-2xl border bg-card p-4 flex items-start gap-3">
              <IconFileTypePdf size={24} className="text-primary shrink-0 mt-0.5" />
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-foreground truncate">
                  {selectedRechnung.fields.rechnungsnummer ?? 'Rechnung'}
                </p>
                <p className="text-sm text-muted-foreground">
                  {selectedRechnung.kundeName && `${selectedRechnung.kundeName} · `}
                  {selectedRechnung.fields.rechnungsdatum
                    ? formatDate(selectedRechnung.fields.rechnungsdatum)
                    : ''}
                  {selectedRechnung.fields.bruttobetrag != null && (
                    <> · {formatCurrency(selectedRechnung.fields.bruttobetrag)}</>
                  )}
                </p>
              </div>
              {selectedRechnung.fields.status && (
                <StatusBadge
                  statusKey={selectedRechnung.fields.status.key}
                  label={selectedRechnung.fields.status.label}
                />
              )}
            </div>
          ) : (
            <div className="text-center py-8 space-y-3">
              <p className="text-sm text-muted-foreground">
                Kein Rechnungsdatensatz ausgewählt — bitte starte von vorne.
              </p>
              <Button variant="outline" onClick={() => setStep(1)}>
                Neu starten
              </Button>
            </div>
          )}

          {selectedRechnung && (
            <div className="rounded-2xl border bg-card p-6 space-y-5">
              <h2 className="font-semibold text-foreground">PDF-Datei hochladen</h2>

              {/* PDF file upload — required */}
              <div className="space-y-2">
                <Label htmlFor="pdf_datei" className="flex items-center gap-1.5">
                  <IconUpload size={15} className="shrink-0" />
                  PDF-Datei
                  <span className="text-destructive ml-0.5">*</span>
                </Label>
                <Input
                  id="pdf_datei"
                  type="file"
                  accept=".pdf,.png,.jpg,.jpeg"
                  onChange={(e) => {
                    const f = e.target.files?.[0] ?? null;
                    setPdfFile(f);
                  }}
                  className="cursor-pointer"
                />
                {pdfFile && (
                  <p className="text-xs text-muted-foreground">
                    Ausgewählt: <span className="font-medium">{pdfFile.name}</span>
                  </p>
                )}
              </div>

              {/* Erstellt von — optional */}
              <div className="space-y-2">
                <Label htmlFor="erstellt_von" className="flex items-center gap-1.5">
                  <IconUser size={15} className="shrink-0" />
                  Erstellt von
                  <span className="text-xs text-muted-foreground ml-1">(optional)</span>
                </Label>
                <Input
                  id="erstellt_von"
                  value={erstelltVon}
                  onChange={(e) => setErstelltVon(e.target.value)}
                  placeholder="Name des Erstellers"
                />
              </div>

              {/* Anmerkungen — optional */}
              <div className="space-y-2">
                <Label htmlFor="anmerkungen" className="flex items-center gap-1.5">
                  <IconNotes size={15} className="shrink-0" />
                  Anmerkungen
                  <span className="text-xs text-muted-foreground ml-1">(optional)</span>
                </Label>
                <Textarea
                  id="anmerkungen"
                  value={anmerkungen}
                  onChange={(e) => setAnmerkungen(e.target.value)}
                  placeholder="Optionale Hinweise zum PDF …"
                  rows={3}
                />
              </div>

              {saveError && (
                <div className="flex items-center gap-2 rounded-xl bg-destructive/10 px-3 py-2 text-sm text-destructive">
                  <IconAlertCircle size={16} className="shrink-0" />
                  {saveError}
                </div>
              )}

              <div className="flex gap-3 flex-wrap">
                <Button
                  variant="outline"
                  onClick={() => setStep(1)}
                  disabled={saving}
                >
                  Zurück
                </Button>
                <Button
                  onClick={handleSave}
                  disabled={!pdfFile || saving}
                  className="flex-1 sm:flex-none"
                >
                  {saving ? 'Wird gespeichert …' : 'PDF speichern'}
                </Button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Step 3: Erfolg */}
      {step === 3 && (
        <div>
          {selectedRechnung ? (
            <div className="rounded-2xl border bg-card p-8 text-center space-y-6">
              <div className="flex justify-center">
                <IconCircleCheck size={56} className="text-green-500" />
              </div>
              <div className="space-y-1">
                <h2 className="text-xl font-semibold text-foreground">PDF gespeichert!</h2>
                <p className="text-muted-foreground text-sm">
                  Das Rechnungs-PDF wurde erfolgreich angelegt.
                </p>
              </div>

              {/* Summary card */}
              <div className="rounded-xl border bg-secondary/40 p-4 text-left space-y-2 mx-auto max-w-sm">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm text-muted-foreground">Rechnung</span>
                  <span className="font-medium text-foreground text-sm truncate max-w-[60%]">
                    {selectedRechnung.fields.rechnungsnummer ?? '–'}
                  </span>
                </div>
                {selectedRechnung.kundeName && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm text-muted-foreground">Kunde</span>
                    <span className="font-medium text-foreground text-sm truncate max-w-[60%]">
                      {selectedRechnung.kundeName}
                    </span>
                  </div>
                )}
                {selectedRechnung.fields.bruttobetrag != null && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm text-muted-foreground">Bruttobetrag</span>
                    <span className="font-semibold text-foreground text-sm">
                      {formatCurrency(selectedRechnung.fields.bruttobetrag)}
                    </span>
                  </div>
                )}
                {pdfFile && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm text-muted-foreground">Datei</span>
                    <span className="text-sm text-muted-foreground truncate max-w-[60%]">
                      {pdfFile.name}
                    </span>
                  </div>
                )}
              </div>

              <div className="flex flex-col sm:flex-row gap-3 justify-center pt-2">
                <Button onClick={handleReset} variant="outline">
                  Weiteres PDF erstellen
                </Button>
                <a href="#/">
                  <Button className="w-full sm:w-auto">Zurück zum Dashboard</Button>
                </a>
              </div>
            </div>
          ) : (
            <div className="text-center py-12 space-y-3">
              <p className="text-sm text-muted-foreground">
                Dieser Schritt braucht die Auswahl aus Schritt 1.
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
