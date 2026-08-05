/**
 * Jahresinspektion planen — 2-Schritt-Wizard.
 * Steps: 1) Fahrzeug auswählen → 2) Wunschtermin & Hinweise eingeben → Bestätigung.
 * Reads: fahrzeuge, auftraege, kunden (für enrichment + Auftragsnummer).
 * Writes: jahresinspektion_planen (createJahresinspektionPlanenEntry), auftraege (createAuftraegeEntry).
 * Composes: IntentWizardShell, EntitySelectStep, StatusBadge.
 */

import { useState } from 'react';
import { format } from 'date-fns';
import { IconCar, IconCalendar, IconCircleCheck, IconAlertCircle } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { IntentWizardShell } from '@/components/blocks/IntentWizardShell';
import { EntitySelectStep } from '@/components/blocks/EntitySelectStep';
import { useDashboardData } from '@/hooks/useDashboardData';
import { enrichFahrzeuge } from '@/lib/enrich';
import type { EnrichedFahrzeuge } from '@/types/enriched';
import { APP_IDS } from '@/types/app';
import { LivingAppsService, createRecordUrl, extractRecordId } from '@/services/livingAppsService';
import { formatDate } from '@/lib/formatters';

export default function JahresinspektionPlanenPage() {
  const { fahrzeuge, kunden, auftraege, kundenMap, loading, error, fetchAll } = useDashboardData();

  const [step, setStep] = useState(1);
  const [selectedFahrzeug, setSelectedFahrzeug] = useState<EnrichedFahrzeuge | null>(null);
  const [wunschtermin, setWunschtermin] = useState('');
  const [zusatzhinweise, setZusatzhinweise] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [createdAuftragsnummer, setCreatedAuftragsnummer] = useState<string | null>(null);
  // Guards against duplicate creates on retry
  const [inspektionId, setInspektionId] = useState<string | null>(null);
  const [auftragId, setAuftragId] = useState<string | null>(null);

  const enrichedFahrzeuge = enrichFahrzeuge(fahrzeuge, { kundenMap });

  const handleFahrzeugSelect = (id: string) => {
    const f = enrichedFahrzeuge.find(f => f.record_id === id) ?? null;
    setSelectedFahrzeug(f);
    setStep(2);
  };

  const handleSubmit = async () => {
    if (!selectedFahrzeug || !wunschtermin) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      // Step 1: Create JahresinspektionPlanen entry (idempotent on retry)
      let iid = inspektionId;
      if (!iid) {
        const inspektion = await LivingAppsService.createJahresinspektionPlanenEntry({
          fahrzeug: createRecordUrl(APP_IDS.FAHRZEUGE, selectedFahrzeug.record_id),
          wunschtermin,
          zusatzhinweise: zusatzhinweise || undefined,
        });
        iid = inspektion.record_id;
        setInspektionId(iid);
      }

      // Step 2: Derive running Auftragsnummer from existing auftraege count
      let aid = auftragId;
      if (!aid) {
        const year = format(new Date(), 'yyyy');
        const num = String(auftraege.length + 1).padStart(3, '0');
        const auftragsnummer = `AU-${year}-${num}`;

        const kundeId = extractRecordId(selectedFahrzeug.fields.kunde);

        const auftrag = await LivingAppsService.createAuftraegeEntry({
          auftragsnummer,
          status: 'offen',
          arbeitsbeschreibung: 'Jahresinspektion nach Herstellervorgabe',
          geplanter_termin: wunschtermin,
          ...(kundeId ? { kunde: createRecordUrl(APP_IDS.KUNDEN, kundeId) } : {}),
          fahrzeug: createRecordUrl(APP_IDS.FAHRZEUGE, selectedFahrzeug.record_id),
        });
        aid = auftrag.record_id;
        setAuftragId(aid);
        setCreatedAuftragsnummer(auftragsnummer);
      }

      await fetchAll();
      setStep(3);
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
    setSubmitting(false);
    setSubmitError(null);
    setCreatedAuftragsnummer(null);
    setInspektionId(null);
    setAuftragId(null);
  };

  return (
    <IntentWizardShell
      title="Jahresinspektion planen"
      subtitle="Fahrzeug auswählen und Termin festlegen"
      steps={[{ label: 'Fahrzeug' }, { label: 'Termin' }, { label: 'Fertig' }]}
      currentStep={step}
      onStepChange={setStep}
      loading={loading}
      error={error}
      onRetry={fetchAll}
    >
      {/* Step 1: Fahrzeug auswählen */}
      {step === 1 && (
        <EntitySelectStep
          items={enrichedFahrzeuge.map(f => ({
            id: f.record_id,
            title: [f.fields.kennzeichen, f.fields.marke, f.fields.modell].filter(Boolean).join(' · ') || 'Fahrzeug ohne Kennzeichen',
            subtitle: f.kundeName ? `Kunde: ${f.kundeName}` : undefined,
            icon: <IconCar size={20} className="text-primary" />,
          }))}
          onSelect={handleFahrzeugSelect}
          searchPlaceholder="Kennzeichen, Marke oder Modell suchen …"
          emptyText="Kein Fahrzeug gefunden"
          emptyIcon={<IconCar size={32} className="text-muted-foreground" />}
        />
      )}

      {/* Step 2: Wunschtermin & Hinweise */}
      {step === 2 && (
        selectedFahrzeug ? (
          <div className="space-y-6 max-w-lg mx-auto">
            {/* Fahrzeug-Zusammenfassung */}
            <div className="rounded-2xl border bg-card p-4 flex items-center gap-3">
              <div className="rounded-full bg-primary/10 p-2">
                <IconCar size={20} className="text-primary" />
              </div>
              <div className="min-w-0">
                <p className="font-medium truncate">
                  {[selectedFahrzeug.fields.kennzeichen, selectedFahrzeug.fields.marke, selectedFahrzeug.fields.modell].filter(Boolean).join(' · ')}
                </p>
                {selectedFahrzeug.kundeName && (
                  <p className="text-sm text-muted-foreground truncate">Kunde: {selectedFahrzeug.kundeName}</p>
                )}
                {selectedFahrzeug.fields.letzte_inspektion && (
                  <p className="text-xs text-muted-foreground">
                    Letzte Inspektion: {formatDate(selectedFahrzeug.fields.letzte_inspektion)}
                  </p>
                )}
              </div>
            </div>

            {/* Formular */}
            <div className="space-y-4">
              <div className="space-y-1.5">
                <label htmlFor="wunschtermin" className="text-sm font-medium">
                  Wunschtermin <span className="text-destructive">*</span>
                </label>
                <Input
                  id="wunschtermin"
                  type="datetime-local"
                  value={wunschtermin}
                  onChange={e => setWunschtermin(e.target.value)}
                  className="w-full"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="zusatzhinweise" className="text-sm font-medium text-foreground">
                  Zusatzhinweise <span className="text-muted-foreground font-normal">(optional)</span>
                </label>
                <Textarea
                  id="zusatzhinweise"
                  value={zusatzhinweise}
                  onChange={e => setZusatzhinweise(e.target.value)}
                  placeholder="z. B. Ölwechsel, Reifenwechsel, besondere Auffälligkeiten …"
                  rows={3}
                  className="w-full resize-none"
                />
              </div>
            </div>

            {submitError && (
              <div className="rounded-xl border border-destructive/30 bg-destructive/10 p-3 flex items-start gap-2 text-sm text-destructive">
                <IconAlertCircle size={16} className="shrink-0 mt-0.5" />
                <span>{submitError}</span>
              </div>
            )}

            <div className="flex gap-3">
              <Button
                variant="outline"
                onClick={() => setStep(1)}
                className="flex-1"
                disabled={submitting}
              >
                Zurück
              </Button>
              <Button
                onClick={handleSubmit}
                disabled={!wunschtermin || submitting}
                className="flex-1"
              >
                <IconCalendar size={16} className="mr-2 shrink-0" />
                {submitting ? 'Wird angelegt …' : 'Inspektion anlegen'}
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

      {/* Step 3: Erfolg */}
      {step === 3 && (
        createdAuftragsnummer ? (
          <div className="max-w-lg mx-auto space-y-6 text-center py-4">
            <div className="flex justify-center">
              <div className="rounded-full bg-primary/10 p-4">
                <IconCircleCheck size={48} className="text-primary" stroke={1.5} />
              </div>
            </div>

            <div className="space-y-1">
              <h2 className="text-xl font-semibold">Jahresinspektion geplant!</h2>
              <p className="text-muted-foreground text-sm">
                Die Inspektion wurde erfolgreich erfasst und ein Auftrag angelegt.
              </p>
            </div>

            <div className="rounded-2xl border bg-card p-4 text-left space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-sm text-muted-foreground">Auftragsnummer</span>
                <span className="font-mono font-medium">{createdAuftragsnummer}</span>
              </div>
              {selectedFahrzeug && (
                <div className="flex items-center justify-between">
                  <span className="text-sm text-muted-foreground">Fahrzeug</span>
                  <span className="font-medium">
                    {[selectedFahrzeug.fields.kennzeichen, selectedFahrzeug.fields.marke, selectedFahrzeug.fields.modell].filter(Boolean).join(' · ')}
                  </span>
                </div>
              )}
              {wunschtermin && (
                <div className="flex items-center justify-between">
                  <span className="text-sm text-muted-foreground">Wunschtermin</span>
                  <span className="font-medium">
                    {format(new Date(wunschtermin), "dd.MM.yyyy 'um' HH:mm 'Uhr'")}
                  </span>
                </div>
              )}
              {zusatzhinweise && (
                <div className="pt-1 border-t">
                  <span className="text-sm text-muted-foreground block mb-1">Hinweise</span>
                  <span className="text-sm">{zusatzhinweise}</span>
                </div>
              )}
            </div>

            <div className="flex flex-col sm:flex-row gap-3 justify-center">
              <Button onClick={handleReset} variant="outline">
                Weitere Inspektion planen
              </Button>
              <a href="#/">
                <Button className="w-full sm:w-auto">Zurück zum Dashboard</Button>
              </a>
            </div>
          </div>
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
