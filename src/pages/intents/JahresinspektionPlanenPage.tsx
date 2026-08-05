/**
 * Jahresinspektion planen — 3-Schritt-Wizard.
 * Steps: 1) Fahrzeug auswählen → 2) Termin & Hinweise → 3) Auftrag anlegen & bestätigen.
 * Reads: fahrzeuge. Writes: auftraege (createAuftraegeEntry), jahresinspektion_planen (createJahresinspektionPlanenEntry).
 * Composes: IntentWizardShell, EntitySelectStep.
 */
import { useState } from 'react';
import { format } from 'date-fns';
import { IconCar, IconCalendar, IconCheck } from '@tabler/icons-react';
import { IntentWizardShell } from '@/components/blocks/IntentWizardShell';
import { EntitySelectStep } from '@/components/blocks/EntitySelectStep';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useDashboardData } from '@/hooks/useDashboardData';
import type { Fahrzeuge } from '@/types/app';
import { APP_IDS } from '@/types/app';
import { LivingAppsService, createRecordUrl, extractRecordId } from '@/services/livingAppsService';

const WIZARD_STEPS = [
  { label: 'Fahrzeug' },
  { label: 'Termin' },
  { label: 'Auftrag' },
];

export default function JahresinspektionPlanenPage() {
  const { fahrzeuge, loading, error, fetchAll } = useDashboardData();

  const [step, setStep] = useState(1);
  const [selectedFahrzeug, setSelectedFahrzeug] = useState<Fahrzeuge | null>(null);
  const [wunschtermin, setWunschtermin] = useState('');
  const [zusatzhinweise, setZusatzhinweise] = useState('');
  const [auftragsnummer, setAuftragsnummer] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [createdAuftragId, setCreatedAuftragId] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const handleFahrzeugSelect = (id: string) => {
    const fz = fahrzeuge.find(f => f.record_id === id) ?? null;
    setSelectedFahrzeug(fz);
    setStep(2);
  };

  const handleTerminWeiter = () => {
    if (!wunschtermin) return;
    setStep(3);
  };

  const handleSubmit = async () => {
    if (!selectedFahrzeug || !wunschtermin || !auftragsnummer) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      // Idempotency guard: only create the Auftrag if we don't already have one
      let auftragId = createdAuftragId;
      if (!auftragId) {
        const kundeId = extractRecordId(selectedFahrzeug.fields.kunde);
        const auftrag = await LivingAppsService.createAuftraegeEntry({
          auftragsnummer,
          status: 'offen',
          arbeitsbeschreibung: 'Jahresinspektion nach Herstellervorgabe',
          geplanter_termin: format(new Date(wunschtermin), "yyyy-MM-dd'T'HH:mm"),
          ...(kundeId ? { kunde: createRecordUrl(APP_IDS.KUNDEN, kundeId) } : {}),
          fahrzeug: createRecordUrl(APP_IDS.FAHRZEUGE, selectedFahrzeug.record_id),
        });
        auftragId = auftrag.record_id;
        setCreatedAuftragId(auftragId);
      }

      await LivingAppsService.createJahresinspektionPlanenEntry({
        fahrzeug: createRecordUrl(APP_IDS.FAHRZEUGE, selectedFahrzeug.record_id),
        wunschtermin: format(new Date(wunschtermin), "yyyy-MM-dd'T'HH:mm"),
        ...(zusatzhinweise ? { zusatzhinweise } : {}),
      });

      await fetchAll();
      setDone(true);
    } catch (e) {
      setSubmitError(e instanceof Error ? e.message : 'Unbekannter Fehler');
    } finally {
      setSubmitting(false);
    }
  };

  const handleReset = () => {
    setStep(1);
    setSelectedFahrzeug(null);
    setWunschtermin('');
    setZusatzhinweise('');
    setAuftragsnummer('');
    setSubmitError(null);
    setCreatedAuftragId(null);
    setDone(false);
  };

  return (
    <IntentWizardShell
      title="Jahresinspektion planen"
      subtitle="Fahrzeug auswählen, Termin festlegen und Auftrag anlegen"
      steps={WIZARD_STEPS}
      currentStep={step}
      onStepChange={setStep}
      loading={loading}
      error={error}
      onRetry={fetchAll}
    >
      {/* ── Step 1: Fahrzeug auswählen ─────────────────────────────── */}
      {step === 1 && (
        <EntitySelectStep
          items={fahrzeuge.map(f => ({
            id: f.record_id,
            title: [f.fields.kennzeichen, f.fields.marke, f.fields.modell].filter(Boolean).join(' · ') || 'Unbekanntes Fahrzeug',
            subtitle: f.fields.baujahr ? `Baujahr ${f.fields.baujahr}` : undefined,
            icon: <IconCar size={20} className="text-primary" />,
          }))}
          onSelect={handleFahrzeugSelect}
          searchPlaceholder="Kennzeichen, Marke oder Modell suchen …"
          emptyText="Keine Fahrzeuge gefunden"
          emptyIcon={<IconCar size={32} className="text-muted-foreground" />}
        />
      )}

      {/* ── Step 2: Termin und Hinweise ────────────────────────────── */}
      {step === 2 && (
        selectedFahrzeug ? (
          <div className="space-y-6 max-w-lg mx-auto">
            {/* Fahrzeug-Zusammenfassung */}
            <div className="rounded-2xl border bg-secondary/40 px-4 py-3 flex items-center gap-3">
              <IconCar size={20} className="text-primary shrink-0" />
              <div className="min-w-0">
                <p className="font-medium text-sm truncate">
                  {[selectedFahrzeug.fields.kennzeichen, selectedFahrzeug.fields.marke, selectedFahrzeug.fields.modell]
                    .filter(Boolean).join(' · ')}
                </p>
                {selectedFahrzeug.fields.baujahr && (
                  <p className="text-xs text-muted-foreground">Baujahr {selectedFahrzeug.fields.baujahr}</p>
                )}
              </div>
            </div>

            {/* Wunschtermin */}
            <div className="space-y-2">
              <Label htmlFor="wunschtermin" className="text-sm font-medium">
                Wunschtermin <span className="text-destructive">*</span>
              </Label>
              <Input
                id="wunschtermin"
                type="datetime-local"
                value={wunschtermin}
                onChange={e => setWunschtermin(e.target.value)}
                className="w-full"
              />
            </div>

            {/* Zusatzhinweise */}
            <div className="space-y-2">
              <Label htmlFor="zusatzhinweise" className="text-sm font-medium">
                Zusatzhinweise <span className="text-muted-foreground text-xs">(optional)</span>
              </Label>
              <Textarea
                id="zusatzhinweise"
                value={zusatzhinweise}
                onChange={e => setZusatzhinweise(e.target.value)}
                placeholder="z. B. Ölwechsel, Bremsflüssigkeit prüfen …"
                rows={3}
                className="w-full"
              />
            </div>

            <div className="flex gap-3 pt-2">
              <Button variant="outline" onClick={() => setStep(1)} className="flex-1">
                Zurück
              </Button>
              <Button
                onClick={handleTerminWeiter}
                disabled={!wunschtermin}
                className="flex-1"
              >
                <IconCalendar size={16} className="shrink-0 mr-2" />
                Weiter zu Schritt 3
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

      {/* ── Step 3: Auftrag anlegen ────────────────────────────────── */}
      {step === 3 && (
        selectedFahrzeug && wunschtermin ? (
          done ? (
            /* ── Erfolg ── */
            <div className="text-center py-12 space-y-6 max-w-md mx-auto">
              <div className="mx-auto w-14 h-14 rounded-full bg-primary/10 flex items-center justify-center">
                <IconCheck size={28} className="text-primary" />
              </div>
              <div className="space-y-1">
                <h2 className="text-lg font-semibold">Jahresinspektion geplant</h2>
                <p className="text-sm text-muted-foreground">
                  Auftrag und Inspektionseintrag wurden erfolgreich angelegt.
                </p>
              </div>
              <div className="flex flex-col gap-3">
                <Button onClick={handleReset} variant="outline" className="w-full">
                  Neue Jahresinspektion planen
                </Button>
                <a href="#/" className="w-full">
                  <Button className="w-full">Zurück zum Dashboard</Button>
                </a>
              </div>
            </div>
          ) : (
            <div className="space-y-6 max-w-lg mx-auto">
              {/* Zusammenfassung */}
              <div className="rounded-2xl border bg-secondary/40 px-4 py-3 space-y-2">
                <p className="text-xs text-muted-foreground uppercase tracking-wide font-medium">Zusammenfassung</p>
                <div className="flex items-start gap-3">
                  <IconCar size={18} className="text-primary shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <p className="text-sm font-medium truncate">
                      {[selectedFahrzeug.fields.kennzeichen, selectedFahrzeug.fields.marke, selectedFahrzeug.fields.modell]
                        .filter(Boolean).join(' · ')}
                    </p>
                    {selectedFahrzeug.fields.baujahr && (
                      <p className="text-xs text-muted-foreground">Baujahr {selectedFahrzeug.fields.baujahr}</p>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <IconCalendar size={18} className="text-primary shrink-0" />
                  <p className="text-sm">
                    {(() => {
                      try {
                        return format(new Date(wunschtermin), "dd.MM.yyyy 'um' HH:mm 'Uhr'");
                      } catch {
                        return wunschtermin;
                      }
                    })()}
                  </p>
                </div>
                {zusatzhinweise && (
                  <p className="text-sm text-muted-foreground pl-7 line-clamp-2">{zusatzhinweise}</p>
                )}
              </div>

              {/* Auftragsnummer */}
              <div className="space-y-2">
                <Label htmlFor="auftragsnummer" className="text-sm font-medium">
                  Auftragsnummer <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="auftragsnummer"
                  value={auftragsnummer}
                  onChange={e => setAuftragsnummer(e.target.value)}
                  placeholder="z. B. A-2026-0042"
                  className="w-full"
                />
              </div>

              {submitError && (
                <p className="text-sm text-destructive rounded-lg bg-destructive/10 px-3 py-2">
                  {submitError}
                </p>
              )}

              <div className="flex gap-3 pt-2">
                <Button variant="outline" onClick={() => setStep(2)} disabled={submitting} className="flex-1">
                  Zurück
                </Button>
                <Button
                  onClick={handleSubmit}
                  disabled={submitting || !auftragsnummer}
                  className="flex-1"
                >
                  {submitting ? 'Wird angelegt …' : 'Jahresinspektion anlegen'}
                </Button>
              </div>
            </div>
          )
        ) : (
          <div className="text-center py-12 space-y-3">
            <p className="text-sm text-muted-foreground">Dieser Schritt braucht die Auswahl aus Schritt 1.</p>
            <Button variant="outline" onClick={() => setStep(1)}>Neu starten</Button>
          </div>
        )
      )}
    </IntentWizardShell>
  );
}
