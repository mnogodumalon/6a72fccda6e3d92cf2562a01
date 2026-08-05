/**
 * Jahresinspektion planen — 2-Schritt-Wizard.
 * Steps: 1) Fahrzeug auswählen → 2) Wunschtermin & Hinweise erfassen → Bestätigung.
 * Reads: fahrzeuge, kunden. Writes: auftraege (createAuftraegeEntry), jahresinspektion_planen (createJahresinspektionPlanenEntry).
 * Composes: IntentWizardShell, EntitySelectStep.
 */
import { useState } from 'react';
import { IntentWizardShell } from '@/components/blocks/IntentWizardShell';
import { EntitySelectStep } from '@/components/blocks/EntitySelectStep';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Card, CardContent } from '@/components/ui/card';
import { IconCar, IconCalendarCheck, IconCircleCheck, IconAlertTriangle } from '@tabler/icons-react';
import { useDashboardData } from '@/hooks/useDashboardData';
import type { Fahrzeuge } from '@/types/app';
import { APP_IDS } from '@/types/app';
import { LivingAppsService, createRecordUrl, extractRecordId } from '@/services/livingAppsService';
import { formatDate } from '@/lib/formatters';

const STEPS = [
  { label: 'Fahrzeug' },
  { label: 'Termin & Details' },
  { label: 'Fertig' },
];

export default function JahresinspektionPlanenPage() {
  const { fahrzeuge, kunden, loading, error, fetchAll } = useDashboardData();

  const [step, setStep] = useState(1);
  const [selectedFahrzeug, setSelectedFahrzeug] = useState<Fahrzeuge | null>(null);
  const [wunschtermin, setWunschtermin] = useState('');
  const [zusatzhinweise, setZusatzhinweise] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [createdAuftragId, setCreatedAuftragId] = useState<string | null>(null);
  const [createdInspektionId, setCreatedInspektionId] = useState<string | null>(null);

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
      // Guard against duplicate creates on retry
      let auftragId = createdAuftragId;
      if (!auftragId) {
        const auftragsnummer = 'AUF-' + Date.now();
        const kundeId = extractRecordId(selectedFahrzeug.fields.kunde);
        const auftragPayload: Record<string, unknown> = {
          auftragsnummer,
          status: 'offen',
          arbeitsbeschreibung: 'Jahresinspektion nach Herstellervorgabe',
          geplanter_termin: wunschtermin,
          fahrzeug: createRecordUrl(APP_IDS.FAHRZEUGE, selectedFahrzeug.record_id),
        };
        if (kundeId) {
          auftragPayload.kunde = createRecordUrl(APP_IDS.KUNDEN, kundeId);
        }
        const auftrag = await LivingAppsService.createAuftraegeEntry(auftragPayload as Parameters<typeof LivingAppsService.createAuftraegeEntry>[0]);
        auftragId = auftrag.record_id;
        setCreatedAuftragId(auftragId);
      }

      let inspektionId = createdInspektionId;
      if (!inspektionId) {
        const inspektion = await LivingAppsService.createJahresinspektionPlanenEntry({
          fahrzeug: createRecordUrl(APP_IDS.FAHRZEUGE, selectedFahrzeug.record_id),
          wunschtermin,
          zusatzhinweise: zusatzhinweise || undefined,
        });
        inspektionId = inspektion.record_id;
        setCreatedInspektionId(inspektionId);
      }

      await fetchAll();
      setStep(3);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Ein Fehler ist aufgetreten. Bitte erneut versuchen.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleReset = () => {
    setStep(1);
    setSelectedFahrzeug(null);
    setWunschtermin('');
    setZusatzhinweise('');
    setSubmitError(null);
    setCreatedAuftragId(null);
    setCreatedInspektionId(null);
  };

  const kundeForFahrzeug = (fahrzeug: Fahrzeuge) => {
    const kundeId = extractRecordId(fahrzeug.fields.kunde);
    if (!kundeId) return undefined;
    const kunde = kunden.find(k => k.record_id === kundeId);
    if (!kunde) return undefined;
    return [kunde.fields.vorname, kunde.fields.nachname].filter(Boolean).join(' ');
  };

  return (
    <IntentWizardShell
      title="Jahresinspektion planen"
      subtitle="Fahrzeug auswählen und Inspektionstermin anlegen"
      steps={STEPS}
      currentStep={step}
      onStepChange={setStep}
      loading={loading}
      error={error}
      onRetry={fetchAll}
    >
      {/* Schritt 1: Fahrzeug auswählen */}
      {step === 1 && (
        <EntitySelectStep
          items={fahrzeuge.map(f => ({
            id: f.record_id,
            title: [f.fields.kennzeichen, f.fields.marke, f.fields.modell].filter(Boolean).join(' · ') || 'Fahrzeug',
            subtitle: [
              f.fields.baujahr ? `Bj. ${f.fields.baujahr}` : undefined,
              f.fields.letzte_inspektion ? `Letzte Inspektion: ${formatDate(f.fields.letzte_inspektion)}` : 'Noch keine Inspektion',
              kundeForFahrzeug(f) ? `Kunde: ${kundeForFahrzeug(f)}` : undefined,
            ].filter(Boolean).join(' · '),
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
          <div className="space-y-6">
            {/* Ausgewähltes Fahrzeug */}
            <Card className="bg-secondary/50">
              <CardContent className="pt-4 pb-4">
                <div className="flex items-center gap-3">
                  <div className="p-2 rounded-xl bg-primary/10">
                    <IconCar size={20} className="text-primary" />
                  </div>
                  <div className="min-w-0">
                    <p className="font-semibold text-foreground truncate">
                      {[selectedFahrzeug.fields.kennzeichen, selectedFahrzeug.fields.marke, selectedFahrzeug.fields.modell].filter(Boolean).join(' · ') || 'Fahrzeug'}
                    </p>
                    {selectedFahrzeug.fields.letzte_inspektion && (
                      <p className="text-sm text-muted-foreground">
                        Letzte Inspektion: {formatDate(selectedFahrzeug.fields.letzte_inspektion)}
                      </p>
                    )}
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="ml-auto shrink-0"
                    onClick={() => { setSelectedFahrzeug(null); setStep(1); }}
                  >
                    Ändern
                  </Button>
                </div>
              </CardContent>
            </Card>

            {/* Formular */}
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
                  className="w-full"
                />
                <p className="text-xs text-muted-foreground">
                  Bevorzugtes Datum und Uhrzeit für die Jahresinspektion
                </p>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="zusatzhinweise">Zusatzhinweise</Label>
                <Textarea
                  id="zusatzhinweise"
                  value={zusatzhinweise}
                  onChange={e => setZusatzhinweise(e.target.value)}
                  placeholder="Besondere Anforderungen, bekannte Probleme, gewünschte Zusatzarbeiten …"
                  rows={4}
                  className="w-full resize-none"
                />
              </div>
            </div>

            {/* Fehleranzeige */}
            {submitError && (
              <div className="flex items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/10 p-3">
                <IconAlertTriangle size={16} className="text-destructive shrink-0 mt-0.5" />
                <p className="text-sm text-destructive">{submitError}</p>
              </div>
            )}

            {/* Aktionen */}
            <div className="flex flex-wrap gap-3 pt-2">
              <Button
                variant="outline"
                onClick={() => setStep(1)}
                disabled={submitting}
              >
                Zurück
              </Button>
              <Button
                onClick={handleSubmit}
                disabled={!wunschtermin || submitting}
                className="flex-1 sm:flex-none"
              >
                {submitting ? 'Wird angelegt …' : 'Inspektion planen'}
                {!submitting && <IconCalendarCheck size={16} className="ml-2 shrink-0" />}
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

      {/* Schritt 3: Bestätigung */}
      {step === 3 && (
        createdAuftragId && createdInspektionId ? (
          <div className="flex flex-col items-center text-center space-y-6 py-8">
            <div className="p-4 rounded-full bg-primary/10">
              <IconCircleCheck size={48} className="text-primary" stroke={1.5} />
            </div>
            <div className="space-y-2">
              <h2 className="text-xl font-semibold text-foreground">Jahresinspektion geplant!</h2>
              <p className="text-muted-foreground max-w-sm">
                Der Auftrag und der Inspektionseintrag wurden erfolgreich angelegt.
              </p>
            </div>

            {/* Zusammenfassung */}
            <Card className="w-full max-w-sm text-left">
              <CardContent className="pt-4 pb-4 space-y-3">
                <div className="flex items-center gap-2">
                  <IconCar size={16} className="text-muted-foreground shrink-0" />
                  <span className="text-sm font-medium">
                    {[selectedFahrzeug?.fields.kennzeichen, selectedFahrzeug?.fields.marke, selectedFahrzeug?.fields.modell].filter(Boolean).join(' · ')}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <IconCalendarCheck size={16} className="text-muted-foreground shrink-0" />
                  <span className="text-sm">
                    {wunschtermin ? formatDate(wunschtermin) : '—'}
                  </span>
                </div>
                {zusatzhinweise && (
                  <p className="text-sm text-muted-foreground border-t pt-2">{zusatzhinweise}</p>
                )}
              </CardContent>
            </Card>

            <div className="flex flex-wrap gap-3 justify-center">
              <Button onClick={handleReset} variant="outline">
                Neue Inspektion planen
              </Button>
              <Button asChild>
                <a href="#/">Zurück zum Dashboard</a>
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
    </IntentWizardShell>
  );
}
