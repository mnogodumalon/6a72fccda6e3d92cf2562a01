/**
 * Jahresinspektion planen — 3-Schritt-Wizard.
 * Steps: 1) Fahrzeug auswählen → 2) Termin & Hinweise eingeben → 3) Auftrag & Inspektionseintrag anlegen.
 * Reads: fahrzeuge. Writes: auftraege (createAuftraegeEntry), jahresinspektion_planen (createJahresinspektionPlanenEntry).
 * Composes: IntentWizardShell, EntitySelectStep.
 */

import { useState } from 'react';
import { format } from 'date-fns';
import { IconCar, IconCalendar, IconCircleCheck } from '@tabler/icons-react';
import { IntentWizardShell } from '@/components/blocks/IntentWizardShell';
import { EntitySelectStep } from '@/components/blocks/EntitySelectStep';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { useDashboardData } from '@/hooks/useDashboardData';
import { LivingAppsService, createRecordUrl, extractRecordId } from '@/services/livingAppsService';
import type { Fahrzeuge } from '@/types/app';
import { APP_IDS } from '@/types/app';

export default function JahresinspektionPlanenPage() {
  const { fahrzeuge, loading, error, fetchAll } = useDashboardData();

  const [step, setStep] = useState(1);
  const [selectedFahrzeug, setSelectedFahrzeug] = useState<Fahrzeuge | null>(null);
  const [wunschtermin, setWunschtermin] = useState('');
  const [zusatzhinweise, setZusatzhinweise] = useState('');

  // Step 3 state
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [createdAuftragsnummer, setCreatedAuftragsnummer] = useState<string | null>(null);
  // idempotency: store created auftrag id to prevent double-creation on retry
  const [createdAuftragId, setCreatedAuftragId] = useState<string | null>(null);

  const handleFahrzeugSelect = (id: string) => {
    const found = fahrzeuge.find(f => f.record_id === id) ?? null;
    setSelectedFahrzeug(found);
    setStep(2);
  };

  const handleAnlegen = async () => {
    if (!selectedFahrzeug || !wunschtermin) return;

    setSubmitting(true);
    setSubmitError(null);

    try {
      const auftragsnummer =
        'AU-' + format(new Date(), 'yyyy-MM-dd') + '-' + Math.random().toString(36).slice(2, 6).toUpperCase();

      // Idempotency: only create the Auftrag if we haven't yet
      let auftragId = createdAuftragId;
      if (!auftragId) {
        const kundeId = extractRecordId(selectedFahrzeug.fields.kunde);
        const auftragPayload: Parameters<typeof LivingAppsService.createAuftraegeEntry>[0] = {
          auftragsnummer,
          status: 'offen',
          arbeitsbeschreibung: 'Jahresinspektion nach Herstellervorgabe',
          geplanter_termin: wunschtermin,
          fahrzeug: createRecordUrl(APP_IDS.FAHRZEUGE, selectedFahrzeug.record_id),
          ...(kundeId ? { kunde: createRecordUrl(APP_IDS.KUNDEN, kundeId) } : {}),
        };
        const auftrag = await LivingAppsService.createAuftraegeEntry(auftragPayload);
        auftragId = auftrag.record_id;
        setCreatedAuftragId(auftragId);
        setCreatedAuftragsnummer(auftragsnummer);
      }

      // Always attempt to create the Jahresinspektion record (if first run or previous attempt failed after Auftrag)
      await LivingAppsService.createJahresinspektionPlanenEntry({
        fahrzeug: createRecordUrl(APP_IDS.FAHRZEUGE, selectedFahrzeug.record_id),
        wunschtermin: wunschtermin,
        ...(zusatzhinweise ? { zusatzhinweise } : {}),
      });

      fetchAll();
      setStep(3);
    } catch (e) {
      setSubmitError(e instanceof Error ? e.message : 'Ein Fehler ist aufgetreten.');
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
    setCreatedAuftragsnummer(null);
    setCreatedAuftragId(null);
  };

  return (
    <IntentWizardShell
      title="Jahresinspektion planen"
      subtitle="Fahrzeug auswählen, Wunschtermin eingeben und Auftrag anlegen"
      steps={[{ label: 'Fahrzeug' }, { label: 'Termin' }, { label: 'Fertig' }]}
      currentStep={step}
      onStepChange={setStep}
      loading={loading}
      error={error}
      onRetry={fetchAll}
    >
      {/* ── Schritt 1: Fahrzeug auswählen ── */}
      {step === 1 && (
        <EntitySelectStep
          items={fahrzeuge.map(f => ({
            id: f.record_id,
            title: [f.fields.kennzeichen, f.fields.marke, f.fields.modell].filter(Boolean).join(' – ') || '(Unbekanntes Fahrzeug)',
            subtitle: f.fields.baujahr ? `Bj. ${f.fields.baujahr}` : undefined,
            icon: <IconCar size={20} className="text-primary" />,
          }))}
          onSelect={handleFahrzeugSelect}
          searchPlaceholder="Kennzeichen oder Modell suchen …"
          emptyText="Keine Fahrzeuge gefunden"
          emptyIcon={<IconCar size={32} className="text-muted-foreground" />}
        />
      )}

      {/* ── Schritt 2: Termin & Hinweise ── */}
      {step === 2 && (
        selectedFahrzeug ? (
          <div className="space-y-6">
            {/* Gewähltes Fahrzeug als Kontext */}
            <div className="rounded-2xl border bg-secondary/50 p-4 flex items-center gap-3">
              <IconCar size={20} className="text-primary shrink-0" />
              <div className="min-w-0">
                <p className="font-medium truncate">
                  {[selectedFahrzeug.fields.kennzeichen, selectedFahrzeug.fields.marke, selectedFahrzeug.fields.modell]
                    .filter(Boolean)
                    .join(' – ')}
                </p>
                {selectedFahrzeug.fields.baujahr && (
                  <p className="text-sm text-muted-foreground">Bj. {selectedFahrzeug.fields.baujahr}</p>
                )}
              </div>
            </div>

            {/* Felder */}
            <div className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="wunschtermin">
                  Wunschtermin <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="wunschtermin"
                  type="datetime-local"
                  value={wunschtermin}
                  onChange={e => setWunschtermin(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="zusatzhinweise">Zusatzhinweise (optional)</Label>
                <Textarea
                  id="zusatzhinweise"
                  value={zusatzhinweise}
                  onChange={e => setZusatzhinweise(e.target.value)}
                  placeholder="z. B. bevorzugte Uhrzeit, bekannte Probleme …"
                  rows={3}
                />
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-3 pt-2">
              <Button variant="outline" onClick={() => setStep(1)} className="sm:w-auto w-full">
                Zurück
              </Button>
              <Button
                onClick={handleAnlegen}
                disabled={!wunschtermin || submitting}
                className="sm:w-auto w-full"
              >
                <IconCalendar size={16} className="shrink-0 mr-2" />
                {submitting ? 'Wird angelegt …' : 'Auftrag anlegen'}
              </Button>
            </div>

            {submitError && (
              <p className="text-sm text-destructive rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3">
                {submitError}
              </p>
            )}
          </div>
        ) : (
          <div className="text-center py-12 space-y-3">
            <p className="text-sm text-muted-foreground">Dieser Schritt braucht ein Fahrzeug aus Schritt 1.</p>
            <Button variant="outline" onClick={() => setStep(1)}>Neu starten</Button>
          </div>
        )
      )}

      {/* ── Schritt 3: Bestätigung ── */}
      {step === 3 && (
        createdAuftragsnummer ? (
          <div className="flex flex-col items-center text-center py-10 space-y-5">
            <IconCircleCheck size={56} className="text-primary" stroke={1.5} />
            <div className="space-y-1">
              <h2 className="text-xl font-semibold">Jahresinspektion geplant!</h2>
              <p className="text-muted-foreground text-sm">
                Auftrag <span className="font-mono font-medium text-foreground">{createdAuftragsnummer}</span> wurde
                angelegt und die Inspektion vorgemerkt.
              </p>
            </div>

            {selectedFahrzeug && (
              <div className="rounded-2xl border bg-secondary/50 px-5 py-3 text-sm text-muted-foreground w-full max-w-sm">
                <span className="font-medium text-foreground">
                  {[selectedFahrzeug.fields.kennzeichen, selectedFahrzeug.fields.marke, selectedFahrzeug.fields.modell]
                    .filter(Boolean)
                    .join(' – ')}
                </span>
                {wunschtermin && (
                  <span className="block mt-0.5">
                    Wunschtermin: {wunschtermin.replace('T', ' ')}
                  </span>
                )}
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-3 w-full max-w-sm">
              <Button onClick={handleReset} variant="outline" className="w-full">
                Weitere Inspektion planen
              </Button>
              <a href="#/" className="w-full">
                <Button className="w-full">Zurück zum Dashboard</Button>
              </a>
            </div>
          </div>
        ) : (
          <div className="text-center py-12 space-y-3">
            <p className="text-sm text-muted-foreground">Dieser Schritt braucht die Auswahl aus Schritt 1 und 2.</p>
            <Button variant="outline" onClick={() => setStep(1)}>Neu starten</Button>
          </div>
        )
      )}
    </IntentWizardShell>
  );
}
