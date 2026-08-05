/**
 * Jahresinspektion planen — 2-Schritt-Wizard.
 * Steps: 1) Fahrzeug wählen → 2) Termin & Details erfassen → Jahresinspektion + Auftrag anlegen.
 * Reads: fahrzeuge. Writes: jahresinspektion_planen (createJahresinspektionPlanenEntry), auftraege (createAuftraegeEntry).
 * Composes: IntentWizardShell, EntitySelectStep.
 */

import { useState } from 'react';
import { format } from 'date-fns';
import { IconCar, IconCalendarCheck, IconCircleCheck } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { IntentWizardShell } from '@/components/blocks/IntentWizardShell';
import { EntitySelectStep } from '@/components/blocks/EntitySelectStep';
import { useDashboardData } from '@/hooks/useDashboardData';
import { LivingAppsService, createRecordUrl } from '@/services/livingAppsService';
import { APP_IDS } from '@/types/app';
import type { Fahrzeuge } from '@/types/app';

const STEPS = [{ label: 'Fahrzeug' }, { label: 'Termin' }, { label: 'Fertig' }];

export default function JahresinspektionPlanenPage() {
  const { fahrzeuge, loading, error, fetchAll } = useDashboardData();

  const [step, setStep] = useState(1);
  const [selectedFahrzeug, setSelectedFahrzeug] = useState<Fahrzeuge | null>(null);
  const [wunschtermin, setWunschtermin] = useState('');
  const [zusatzhinweise, setZusatzhinweise] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [jahresinspektionId, setJahresinspektionId] = useState<string | null>(null);

  const handleFahrzeugSelect = (id: string) => {
    const fahrzeug = fahrzeuge.find(f => f.record_id === id) ?? null;
    setSelectedFahrzeug(fahrzeug);
    setStep(2);
  };

  const handleSubmit = async () => {
    if (!selectedFahrzeug || !wunschtermin) return;
    setSubmitting(true);
    setSubmitError(null);

    try {
      let inspId = jahresinspektionId;
      if (!inspId) {
        const insp = await LivingAppsService.createJahresinspektionPlanenEntry({
          fahrzeug: createRecordUrl(APP_IDS.FAHRZEUGE, selectedFahrzeug.record_id),
          wunschtermin,
          zusatzhinweise: zusatzhinweise || undefined,
        });
        inspId = insp.record_id;
        setJahresinspektionId(inspId);
      }

      const auftragsnummer = 'JI-' + format(new Date(), 'yyyyMMddHHmm');
      await LivingAppsService.createAuftraegeEntry({
        auftragsnummer,
        status: 'offen',
        arbeitsbeschreibung: 'Jahresinspektion nach Herstellervorgabe',
        geplanter_termin: wunschtermin,
        fahrzeug: createRecordUrl(APP_IDS.FAHRZEUGE, selectedFahrzeug.record_id),
        kunde: selectedFahrzeug.fields.kunde,
      });

      await fetchAll();
      setStep(3);
    } catch (e) {
      setSubmitError(e instanceof Error ? e.message : 'Ein Fehler ist aufgetreten. Bitte erneut versuchen.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleReset = () => {
    setStep(1);
    setSelectedFahrzeug(null);
    setWunschtermin('');
    setZusatzhinweise('');
    setSubmitting(false);
    setSubmitError(null);
    setJahresinspektionId(null);
  };

  return (
    <IntentWizardShell
      title="Jahresinspektion planen"
      subtitle="Fahrzeug auswählen und Wunschtermin für die Jahresinspektion festlegen"
      steps={STEPS}
      currentStep={step}
      onStepChange={setStep}
      loading={loading}
      error={error}
      onRetry={fetchAll}
    >
      {/* Schritt 1: Fahrzeug wählen */}
      {step === 1 && (
        <EntitySelectStep
          items={fahrzeuge.map(f => ({
            id: f.record_id,
            title: [f.fields.kennzeichen, f.fields.marke, f.fields.modell].filter(Boolean).join(' · ') || 'Fahrzeug',
            subtitle: f.fields.baujahr ? `Baujahr ${f.fields.baujahr}` : undefined,
            icon: <IconCar size={20} className="text-primary" />,
          }))}
          onSelect={handleFahrzeugSelect}
          searchPlaceholder="Kennzeichen, Marke oder Modell suchen …"
          emptyText="Kein Fahrzeug gefunden"
          emptyIcon={<IconCar size={32} className="text-muted-foreground" />}
        />
      )}

      {/* Schritt 2: Termin & Details */}
      {step === 2 && (
        selectedFahrzeug ? (
          <div className="space-y-6 max-w-lg mx-auto">
            {/* Fahrzeug-Zusammenfassung */}
            <div className="rounded-2xl border bg-card p-4 flex items-start gap-3">
              <IconCar size={20} className="text-primary shrink-0 mt-0.5" />
              <div className="min-w-0">
                <p className="font-medium truncate">
                  {[selectedFahrzeug.fields.kennzeichen, selectedFahrzeug.fields.marke, selectedFahrzeug.fields.modell].filter(Boolean).join(' · ')}
                </p>
                {selectedFahrzeug.fields.baujahr && (
                  <p className="text-sm text-muted-foreground">Baujahr {selectedFahrzeug.fields.baujahr}</p>
                )}
              </div>
              <button
                type="button"
                className="ml-auto text-xs text-muted-foreground hover:text-foreground shrink-0"
                onClick={() => setStep(1)}
              >
                Ändern
              </button>
            </div>

            {/* Wunschtermin */}
            <div className="space-y-2">
              <label htmlFor="wunschtermin" className="block text-sm font-medium">
                Wunschtermin <span className="text-destructive">*</span>
              </label>
              <input
                id="wunschtermin"
                type="datetime-local"
                value={wunschtermin}
                onChange={e => setWunschtermin(e.target.value)}
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              />
            </div>

            {/* Zusatzhinweise */}
            <div className="space-y-2">
              <label htmlFor="zusatzhinweise" className="block text-sm font-medium">
                Zusatzhinweise <span className="text-muted-foreground text-xs">(optional)</span>
              </label>
              <Textarea
                id="zusatzhinweise"
                value={zusatzhinweise}
                onChange={e => setZusatzhinweise(e.target.value)}
                placeholder="z. B. Kundenwünsche, besondere Auffälligkeiten …"
                rows={3}
              />
            </div>

            {/* Fehleranzeige */}
            {submitError && (
              <div className="rounded-lg bg-destructive/10 border border-destructive/20 px-4 py-3 text-sm text-destructive">
                {submitError}
              </div>
            )}

            {/* Aktionen */}
            <div className="flex flex-col sm:flex-row gap-3 pt-2">
              <Button
                variant="outline"
                onClick={() => setStep(1)}
                className="sm:w-auto w-full"
                disabled={submitting}
              >
                Zurück
              </Button>
              <Button
                onClick={handleSubmit}
                disabled={!wunschtermin || submitting}
                className="sm:flex-1 w-full"
              >
                {submitting ? 'Wird gespeichert …' : 'Jahresinspektion planen'}
              </Button>
            </div>
          </div>
        ) : (
          <div className="text-center py-12 space-y-3">
            <p className="text-sm text-muted-foreground">Dieser Schritt braucht die Auswahl aus Schritt 1.</p>
            <Button variant="outline" onClick={() => setStep(1)}>Neu starten</Button>
          </div>
        )
      )}

      {/* Schritt 3: Erfolgsmeldung */}
      {step === 3 && (
        <div className="text-center py-12 space-y-6 max-w-md mx-auto">
          <div className="flex justify-center">
            <IconCircleCheck size={56} className="text-primary" stroke={1.5} />
          </div>
          <div className="space-y-2">
            <h2 className="text-xl font-semibold">Jahresinspektion geplant!</h2>
            <p className="text-sm text-muted-foreground">
              Die Jahresinspektion wurde erfolgreich angelegt und ein Auftrag erstellt.
            </p>
            {selectedFahrzeug && (
              <p className="text-sm text-muted-foreground">
                Fahrzeug:{' '}
                <span className="font-medium text-foreground">
                  {[selectedFahrzeug.fields.kennzeichen, selectedFahrzeug.fields.marke, selectedFahrzeug.fields.modell].filter(Boolean).join(' · ')}
                </span>
              </p>
            )}
            {wunschtermin && (
              <div className="flex items-center justify-center gap-2 text-sm text-muted-foreground">
                <IconCalendarCheck size={16} className="text-primary shrink-0" />
                <span>Wunschtermin: <span className="font-medium text-foreground">{wunschtermin.replace('T', ' ')}</span></span>
              </div>
            )}
          </div>
          <div className="flex flex-col sm:flex-row gap-3 justify-center pt-2">
            <Button onClick={handleReset} variant="outline">
              Neue Jahresinspektion planen
            </Button>
            <a href="#/">
              <Button className="w-full sm:w-auto">Zurück zum Dashboard</Button>
            </a>
          </div>
        </div>
      )}
    </IntentWizardShell>
  );
}
