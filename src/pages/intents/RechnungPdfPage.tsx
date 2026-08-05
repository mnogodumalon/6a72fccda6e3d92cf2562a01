/**
 * Rechnung-PDF erstellen — 3-Schritt-Wizard.
 * Steps: 1) Rechnung auswählen (nur offen/überfällig) → 2) Vorschau & Details prüfen → 3) Dokument speichern.
 * Reads: rechnungen, kundenMap. Writes: rechnungs_pdf_erstellen (createRechnungsPdfErstellenEntry).
 * Composes: IntentWizardShell, EntitySelectStep.
 */
import { useState } from 'react';
import { format } from 'date-fns';
import { IconFileText, IconCheck, IconAlertCircle } from '@tabler/icons-react';
import { IntentWizardShell } from '@/components/blocks/IntentWizardShell';
import { EntitySelectStep } from '@/components/blocks/EntitySelectStep';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { useDashboardData } from '@/hooks/useDashboardData';
import { LivingAppsService, createRecordUrl, extractRecordId } from '@/services/livingAppsService';
import type { Rechnungen } from '@/types/app';

const STEPS = [
  { label: 'Rechnung' },
  { label: 'Vorschau' },
  { label: 'Fertig' },
];

export default function RechnungPdfPage() {
  const { rechnungen, kundenMap, loading, error, fetchAll } = useDashboardData();

  const [step, setStep] = useState(1);
  const [selectedRechnung, setSelectedRechnung] = useState<Rechnungen | null>(null);
  const [erstelltVon, setErstelltVon] = useState('');
  const [anmerkungen, setAnmerkungen] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedId, setSavedId] = useState<string | null>(null);

  const eligibleRechnungen = rechnungen.filter(
    r => r.fields.status?.key === 'offen' || r.fields.status?.key === 'ueberfaellig'
  );

  const handleSelectRechnung = (id: string) => {
    const found = rechnungen.find(r => r.record_id === id) ?? null;
    setSelectedRechnung(found);
    setStep(2);
  };

  const handleSave = async () => {
    if (!selectedRechnung) return;
    if (savedId) return; // idempotency guard

    setSaving(true);
    setSaveError(null);
    try {
      const result = await LivingAppsService.createRechnungsPdfErstellenEntry({
        rechnung: createRecordUrl('6a72fc9b3efc591b5983de85', selectedRechnung.record_id),
        erstellt_am: format(new Date(), 'yyyy-MM-dd'),
        erstellt_von: erstelltVon || undefined,
        anmerkungen: anmerkungen || undefined,
      });
      setSavedId(result.record_id);
      fetchAll();
      setStep(3);
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : 'Fehler beim Speichern');
    } finally {
      setSaving(false);
    }
  };

  const handleReset = () => {
    setStep(1);
    setSelectedRechnung(null);
    setErstelltVon('');
    setAnmerkungen('');
    setSaving(false);
    setSaveError(null);
    setSavedId(null);
  };

  const kundenName = (() => {
    if (!selectedRechnung) return '–';
    const kundeId = extractRecordId(selectedRechnung.fields.kunde);
    if (!kundeId) return '–';
    const kunde = kundenMap.get(kundeId);
    if (!kunde) return '–';
    const { vorname, nachname } = kunde.fields;
    return [vorname, nachname].filter(Boolean).join(' ') || '–';
  })();

  return (
    <IntentWizardShell
      title="Rechnungs-Dokument erstellen"
      subtitle="Rechnung auswählen, Daten prüfen und Dokument speichern"
      steps={STEPS}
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
            title: r.fields.rechnungsnummer ?? '(ohne Nummer)',
            subtitle: [
              r.fields.faelligkeitsdatum ? `Fällig: ${r.fields.faelligkeitsdatum}` : null,
              r.fields.bruttobetrag != null ? `${r.fields.bruttobetrag} EUR` : null,
            ].filter(Boolean).join(' | '),
            status: r.fields.status
              ? { key: r.fields.status.key, label: r.fields.status.label }
              : undefined,
            icon: <IconFileText size={20} className="text-primary" />,
          }))}
          onSelect={handleSelectRechnung}
          searchPlaceholder="Rechnungsnummer suchen …"
          emptyText="Keine offenen oder überfälligen Rechnungen gefunden"
          emptyIcon={<IconFileText size={32} className="text-muted-foreground" />}
        />
      )}

      {/* Step 2: Vorschau & Details */}
      {step === 2 && (
        selectedRechnung ? (
          <div className="space-y-6 max-w-xl mx-auto">
            <div className="rounded-2xl border bg-card p-5 space-y-3">
              <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">
                Rechnungsdaten
              </h2>
              <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm">
                <dt className="text-muted-foreground">Rechnungsnummer</dt>
                <dd className="font-medium">{selectedRechnung.fields.rechnungsnummer ?? '–'}</dd>

                <dt className="text-muted-foreground">Rechnungsdatum</dt>
                <dd>{selectedRechnung.fields.rechnungsdatum ?? '–'}</dd>

                <dt className="text-muted-foreground">Fälligkeitsdatum</dt>
                <dd>{selectedRechnung.fields.faelligkeitsdatum ?? '–'}</dd>

                <dt className="text-muted-foreground">Nettobetrag</dt>
                <dd>{selectedRechnung.fields.nettobetrag != null ? `${selectedRechnung.fields.nettobetrag} EUR` : '–'}</dd>

                <dt className="text-muted-foreground">MwSt-Satz</dt>
                <dd>{selectedRechnung.fields.mwst_satz?.label ?? '–'}</dd>

                <dt className="text-muted-foreground">Bruttobetrag</dt>
                <dd className="font-semibold">{selectedRechnung.fields.bruttobetrag != null ? `${selectedRechnung.fields.bruttobetrag} EUR` : '–'}</dd>

                <dt className="text-muted-foreground">Kunde</dt>
                <dd>{kundenName}</dd>

                {selectedRechnung.fields.bemerkungen && (
                  <>
                    <dt className="text-muted-foreground">Bemerkungen</dt>
                    <dd className="col-span-1">{selectedRechnung.fields.bemerkungen}</dd>
                  </>
                )}
              </dl>
            </div>

            <div className="rounded-2xl border bg-card p-5 space-y-4">
              <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">
                Optionale Angaben
              </h2>
              <div className="space-y-3">
                <div className="space-y-1">
                  <label htmlFor="erstellt_von" className="text-sm font-medium">
                    Erstellt von
                  </label>
                  <Input
                    id="erstellt_von"
                    value={erstelltVon}
                    onChange={e => setErstelltVon(e.target.value)}
                    placeholder="Name der erstellenden Person"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="anmerkungen" className="text-sm font-medium">
                    Anmerkungen
                  </label>
                  <Textarea
                    id="anmerkungen"
                    value={anmerkungen}
                    onChange={e => setAnmerkungen(e.target.value)}
                    placeholder="Optionale Hinweise zum Dokument"
                    rows={3}
                  />
                </div>
              </div>
            </div>

            {saveError && (
              <div className="flex items-center gap-2 rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
                <IconAlertCircle size={16} className="shrink-0" />
                {saveError}
              </div>
            )}

            <div className="flex gap-3">
              <Button variant="outline" onClick={() => setStep(1)} className="flex-1">
                Zurück
              </Button>
              <Button onClick={handleSave} disabled={saving} className="flex-1">
                {saving ? 'Wird gespeichert …' : 'Dokument erstellen'}
              </Button>
            </div>
          </div>
        ) : (
          <div className="text-center py-12 space-y-3">
            <p className="text-sm text-muted-foreground">Dieser Schritt benötigt eine ausgewählte Rechnung aus Schritt 1.</p>
            <Button variant="outline" onClick={() => setStep(1)}>Neu starten</Button>
          </div>
        )
      )}

      {/* Step 3: Erfolg */}
      {step === 3 && (
        savedId ? (
          <div className="text-center py-12 space-y-6 max-w-sm mx-auto">
            <div className="flex justify-center">
              <div className="rounded-full bg-primary/10 p-4">
                <IconCheck size={40} className="text-primary" />
              </div>
            </div>
            <div className="space-y-2">
              <h2 className="text-xl font-semibold">Dokument gespeichert</h2>
              <p className="text-sm text-muted-foreground">
                Das Rechnungs-Dokument für{' '}
                <span className="font-medium">
                  {selectedRechnung?.fields.rechnungsnummer ?? 'die Rechnung'}
                </span>{' '}
                wurde erfolgreich angelegt.
              </p>
            </div>
            <div className="flex flex-col gap-3">
              <Button onClick={handleReset} variant="outline" className="w-full">
                Weiteres Dokument erstellen
              </Button>
              <a href="#/" className="w-full">
                <Button className="w-full">Zurück zum Dashboard</Button>
              </a>
            </div>
          </div>
        ) : (
          <div className="text-center py-12 space-y-3">
            <p className="text-sm text-muted-foreground">Dieser Schritt benötigt eine gespeicherte Aktion aus Schritt 2.</p>
            <Button variant="outline" onClick={() => setStep(2)}>Zurück zu Schritt 2</Button>
          </div>
        )
      )}
    </IntentWizardShell>
  );
}
