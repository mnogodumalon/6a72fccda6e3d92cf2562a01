/**
 * Jahresinspektion planen — 3-Schritt-Wizard.
 * Steps: 1) Fahrzeug auswählen → 2) Inspektionsdaten eingeben → 3) Bestätigen & Anlegen.
 * Reads: fahrzeuge. Writes: jahresinspektion_planen (createJahresinspektionPlanenEntry),
 *        auftraege (createAuftraegeEntry).
 * Composes: IntentWizardShell, EntitySelectStep.
 */

import { useState } from 'react';
import { format } from 'date-fns';
import { IconCar, IconCalendarCheck, IconCheck, IconAlertCircle } from '@tabler/icons-react';
import { IntentWizardShell } from '@/components/blocks/IntentWizardShell';
import { EntitySelectStep } from '@/components/blocks/EntitySelectStep';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { useDashboardData } from '@/hooks/useDashboardData';
import type { Fahrzeuge } from '@/types/app';
import { APP_IDS } from '@/types/app';
import { LivingAppsService, createRecordUrl, extractRecordId } from '@/services/livingAppsService';
import { formatDate } from '@/lib/formatters';

const WIZARD_STEPS = [
  { label: 'Fahrzeug' },
  { label: 'Termindaten' },
  { label: 'Bestätigen' },
];

export default function JahresinspektionPlanenPage() {
  const { fahrzeuge, loading, error, fetchAll } = useDashboardData();

  const [step, setStep] = useState(1);

  // Step 1
  const [selectedFahrzeug, setSelectedFahrzeug] = useState<Fahrzeuge | null>(null);

  // Step 2
  const [wunschtermin, setWunschtermin] = useState('');
  const [zusatzhinweise, setZusatzhinweise] = useState('');
  const [auftragsnummer, setAuftragsnummer] = useState('');

  // Step 3 — submit state
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [createdAuftragsnummer, setCreatedAuftragsnummer] = useState<string | null>(null);
  // idempotency guard: store the jahresinspektion record id once created
  const [jahresinspektionId, setJahresinspektionId] = useState<string | null>(null);

  // Derive the suggested Auftragsnummer whenever we move to step 2
  function deriveAuftragsnummer(fahrzeug: Fahrzeuge): string {
    const datePart = format(new Date(), 'yyyyMMdd');
    const kz = fahrzeug.fields.kennzeichen ?? 'UNBEKANNT';
    return `INS-${datePart}-${kz}`;
  }

  function handleFahrzeugSelect(id: string) {
    const fz = fahrzeuge.find(f => f.record_id === id) ?? null;
    setSelectedFahrzeug(fz);
    if (fz) {
      setAuftragsnummer(deriveAuftragsnummer(fz));
    }
    setStep(2);
  }

  function handleToStep3() {
    if (!wunschtermin) return;
    setStep(3);
  }

  async function handleSubmit() {
    if (!selectedFahrzeug || !wunschtermin) return;
    setSubmitting(true);
    setSubmitError(null);

    try {
      // idempotency: create JahresinspektionPlanen only if not yet created
      let jipId = jahresinspektionId;
      if (!jipId) {
        const jip = await LivingAppsService.createJahresinspektionPlanenEntry({
          fahrzeug: createRecordUrl(APP_IDS.FAHRZEUGE, selectedFahrzeug.record_id),
          wunschtermin,
          zusatzhinweise: zusatzhinweise || undefined,
        });
        jipId = jip.record_id;
        setJahresinspektionId(jipId);
      }

      // Build Auftraege payload
      const kundeRawId = extractRecordId(selectedFahrzeug.fields.kunde);
      const auftraegePayload: {
        auftragsnummer?: string;
        status: string;
        arbeitsbeschreibung: string;
        geplanter_termin?: string;
        fahrzeug: string;
        kunde?: string;
      } = {
        auftragsnummer,
        status: 'offen',
        arbeitsbeschreibung: 'Jahresinspektion nach Herstellervorgabe',
        geplanter_termin: wunschtermin,
        fahrzeug: createRecordUrl(APP_IDS.FAHRZEUGE, selectedFahrzeug.record_id),
      };
      if (kundeRawId) {
        auftraegePayload.kunde = createRecordUrl(APP_IDS.KUNDEN, kundeRawId);
      }

      await LivingAppsService.createAuftraegeEntry(auftraegePayload);
      setCreatedAuftragsnummer(auftragsnummer);
      await fetchAll();
    } catch (e) {
      setSubmitError(e instanceof Error ? e.message : 'Unbekannter Fehler beim Anlegen.');
    } finally {
      setSubmitting(false);
    }
  }

  function handleReset() {
    setStep(1);
    setSelectedFahrzeug(null);
    setWunschtermin('');
    setZusatzhinweise('');
    setAuftragsnummer('');
    setSubmitError(null);
    setCreatedAuftragsnummer(null);
    setJahresinspektionId(null);
  }

  return (
    <IntentWizardShell
      title="Jahresinspektion planen"
      subtitle="Fahrzeug wählen, Termin eintragen, Auftrag anlegen."
      steps={WIZARD_STEPS}
      currentStep={step}
      onStepChange={setStep}
      loading={loading}
      error={error}
      onRetry={fetchAll}
    >
      {/* ── Step 1: Fahrzeug auswählen ─────────────────────────────────── */}
      {step === 1 && (
        <EntitySelectStep
          items={fahrzeuge.map(f => ({
            id: f.record_id,
            title: [f.fields.kennzeichen, f.fields.marke, f.fields.modell].filter(Boolean).join(' · ') || '(Fahrzeug ohne Bezeichnung)',
            subtitle: f.fields.letzte_inspektion
              ? `Letzte Inspektion: ${formatDate(f.fields.letzte_inspektion)}`
              : 'Letzte Inspektion: noch keine',
            icon: <IconCar size={20} className="text-primary" />,
          }))}
          onSelect={handleFahrzeugSelect}
          searchPlaceholder="Kennzeichen, Marke oder Modell …"
          emptyText="Kein passendes Fahrzeug gefunden."
          emptyIcon={<IconCar size={32} className="text-muted-foreground" />}
        />
      )}

      {/* ── Step 2: Inspektionsdaten eingeben ──────────────────────────── */}
      {step === 2 && (
        selectedFahrzeug ? (
          <div className="space-y-6">
            {/* Summary card */}
            <div className="rounded-2xl border bg-card p-4 flex items-start gap-3">
              <IconCar size={28} className="text-primary shrink-0 mt-0.5" />
              <div className="min-w-0">
                <p className="font-semibold text-foreground">
                  {selectedFahrzeug.fields.kennzeichen ?? '—'}
                </p>
                <p className="text-sm text-muted-foreground">
                  {[selectedFahrzeug.fields.marke, selectedFahrzeug.fields.modell].filter(Boolean).join(' ')}
                </p>
                {selectedFahrzeug.fields.letzte_inspektion && (
                  <p className="text-xs text-muted-foreground mt-1">
                    Letzte Inspektion: {formatDate(selectedFahrzeug.fields.letzte_inspektion)}
                  </p>
                )}
              </div>
            </div>

            {/* Form */}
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
                <Label htmlFor="auftragsnummer">Auftragsnummer</Label>
                <Input
                  id="auftragsnummer"
                  type="text"
                  value={auftragsnummer}
                  onChange={e => setAuftragsnummer(e.target.value)}
                  placeholder="z. B. INS-20260805-M-AB1234"
                />
                <p className="text-xs text-muted-foreground">
                  Vorschlag basierend auf Datum und Kennzeichen — du kannst ihn anpassen.
                </p>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="zusatzhinweise">Zusatzhinweise (optional)</Label>
                <Textarea
                  id="zusatzhinweise"
                  value={zusatzhinweise}
                  onChange={e => setZusatzhinweise(e.target.value)}
                  placeholder="z. B. Ölwechsel mitplanen, Reifenzustand prüfen …"
                  rows={3}
                />
              </div>
            </div>

            <div className="flex gap-3 pt-2">
              <Button variant="outline" onClick={() => setStep(1)}>
                Zurück
              </Button>
              <Button
                disabled={!wunschtermin}
                onClick={handleToStep3}
                className="flex-1"
              >
                Weiter zu Schritt 3
              </Button>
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
        )
      )}

      {/* ── Step 3: Bestätigen & Anlegen ───────────────────────────────── */}
      {step === 3 && (
        selectedFahrzeug && wunschtermin ? (
          createdAuftragsnummer ? (
            // Success state
            <div className="space-y-6">
              <div className="rounded-2xl border bg-card p-6 flex flex-col items-center gap-4 text-center">
                <div className="w-12 h-12 rounded-full bg-primary/10 flex items-center justify-center">
                  <IconCheck size={28} className="text-primary" />
                </div>
                <div>
                  <p className="font-semibold text-lg">Inspektion erfolgreich geplant!</p>
                  <p className="text-sm text-muted-foreground mt-1">
                    Auftrag <span className="font-mono font-medium">{createdAuftragsnummer}</span> wurde angelegt.
                  </p>
                </div>
              </div>

              <div className="flex flex-col gap-3">
                <Button onClick={handleReset} variant="outline" className="w-full">
                  Neue Jahresinspektion planen
                </Button>
                <a href="#/" className="w-full">
                  <Button variant="ghost" className="w-full">
                    Zurück zum Dashboard
                  </Button>
                </a>
              </div>
            </div>
          ) : (
            // Confirmation summary + submit
            <div className="space-y-6">
              {/* Zusammenfassung */}
              <div className="rounded-2xl border bg-card p-4 space-y-3">
                <p className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">
                  Zusammenfassung
                </p>

                <div className="flex items-center gap-2">
                  <IconCar size={18} className="text-muted-foreground shrink-0" />
                  <div className="min-w-0">
                    <span className="font-medium">{selectedFahrzeug.fields.kennzeichen ?? '—'}</span>
                    {(selectedFahrzeug.fields.marke || selectedFahrzeug.fields.modell) && (
                      <span className="text-muted-foreground ml-2 text-sm">
                        {[selectedFahrzeug.fields.marke, selectedFahrzeug.fields.modell].filter(Boolean).join(' ')}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <IconCalendarCheck size={18} className="text-muted-foreground shrink-0" />
                  <span className="text-sm">{wunschtermin.replace('T', ' ') + ' Uhr'}</span>
                </div>

                <div className="space-y-1 pt-1 border-t">
                  <p className="text-xs text-muted-foreground">Arbeitsbeschreibung</p>
                  <p className="text-sm font-medium">Jahresinspektion nach Herstellervorgabe</p>
                </div>

                <div className="space-y-1">
                  <p className="text-xs text-muted-foreground">Auftragsnummer</p>
                  <p className="text-sm font-mono">{auftragsnummer || '—'}</p>
                </div>

                {zusatzhinweise && (
                  <div className="space-y-1">
                    <p className="text-xs text-muted-foreground">Zusatzhinweise</p>
                    <p className="text-sm">{zusatzhinweise}</p>
                  </div>
                )}
              </div>

              {submitError && (
                <div className="rounded-xl border border-destructive/40 bg-destructive/10 p-3 flex gap-2 text-sm text-destructive">
                  <IconAlertCircle size={16} className="shrink-0 mt-0.5" />
                  <span>{submitError}</span>
                </div>
              )}

              <div className="flex gap-3">
                <Button variant="outline" onClick={() => setStep(2)} disabled={submitting}>
                  Zurück
                </Button>
                <Button
                  className="flex-1"
                  disabled={submitting}
                  onClick={handleSubmit}
                >
                  {submitting ? 'Wird angelegt …' : 'Auftrag anlegen'}
                </Button>
              </div>
            </div>
          )
        ) : (
          <div className="text-center py-12 space-y-3">
            <p className="text-sm text-muted-foreground">
              Dieser Schritt braucht die Angaben aus Schritt 1 und 2.
            </p>
            <Button variant="outline" onClick={() => setStep(1)}>
              Neu starten
            </Button>
          </div>
        )
      )}
    </IntentWizardShell>
  );
}
