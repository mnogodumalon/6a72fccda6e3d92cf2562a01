/**
 * Jahresinspektion planen — geführter 2-Schritt-Ablauf.
 *
 * Steps:
 *   1. Fahrzeug auswählen (aus vorhandener Fahrzeugliste)
 *   2. Wunschtermin eingeben + automatisch einen Auftrag "Jahresinspektion nach Herstellervorgabe" anlegen
 *
 * Reads: Fahrzeuge, Kunden (für Anzeige)
 * Writes: JahresinspektionPlanen (neu), Auftraege (neu, mit Arbeitsbeschreibung vorbelegt)
 * Composes: IntentWizardShell, EntitySelectStep
 */
import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { LivingAppsService, createRecordUrl } from '@/services/livingAppsService';
import type { Fahrzeuge, Kunden } from '@/types/app';
import { APP_IDS } from '@/types/app';
import { format } from 'date-fns';
import { IntentWizardShell } from '@/components/IntentWizardShell';
import { EntitySelectStep } from '@/components/EntitySelectStep';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { IconCar, IconCircleCheck } from '@tabler/icons-react';

export default function JahresinspektionPlanenIntent() {
  const navigate = useNavigate();
  const [step, setStep] = useState(1);
  const [fahrzeuge, setFahrzeuge] = useState<Fahrzeuge[]>([]);
  const [kunden, setKunden] = useState<Kunden[]>([]);
  const [loadingData, setLoadingData] = useState(true);
  const [loadError, setLoadError] = useState<Error | null>(null);
  const [selectedFahrzeug, setSelectedFahrzeug] = useState<Fahrzeuge | null>(null);
  const [wunschtermin, setWunschtermin] = useState('');
  const [zusatzhinweise, setZusatzhinweise] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [createdAuftragNr, setCreatedAuftragNr] = useState('');

  useEffect(() => {
    Promise.all([
      LivingAppsService.getFahrzeuge(),
      LivingAppsService.getKunden(),
    ]).then(([fzList, kList]) => {
      setFahrzeuge(fzList);
      setKunden(kList);
      setLoadingData(false);
    }).catch(e => {
      setLoadError(e instanceof Error ? e : new Error(String(e)));
      setLoadingData(false);
    });
  }, []);

  const kundenNameOf = (fz: Fahrzeuge): string => {
    const raw = fz.fields.kunde;
    if (!raw) return '';
    const kundeId = raw.toString().split('/').pop() ?? '';
    const k = kunden.find(c => c.record_id === kundeId);
    return k ? `${k.fields.vorname ?? ''} ${k.fields.nachname ?? ''}`.trim() : '';
  };

  const handleSubmit = async () => {
    if (!selectedFahrzeug || !wunschtermin) return;
    setSaving(true);
    setSaveError(null);
    try {
      const auftragNr = `JI-${format(new Date(), 'yyyyMMdd-HHmm')}`;

      await LivingAppsService.createJahresinspektionPlanenEntry({
        fahrzeug: createRecordUrl(APP_IDS.FAHRZEUGE, selectedFahrzeug.record_id),
        wunschtermin: wunschtermin,
        zusatzhinweise: zusatzhinweise || undefined,
      });

      await LivingAppsService.createAuftraegeEntry({
        auftragsnummer: auftragNr,
        fahrzeug: createRecordUrl(APP_IDS.FAHRZEUGE, selectedFahrzeug.record_id),
        kunde: selectedFahrzeug.fields.kunde ? selectedFahrzeug.fields.kunde.toString() : undefined,
        arbeitsbeschreibung: 'Jahresinspektion nach Herstellervorgabe',
        geplanter_termin: wunschtermin,
        status: 'offen',
      });

      setCreatedAuftragNr(auftragNr);
      setStep(3);
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : 'Fehler beim Speichern.');
    } finally {
      setSaving(false);
    }
  };

  const wizardSteps = [
    { label: 'Fahrzeug' },
    { label: 'Termin' },
  ];

  return (
    <IntentWizardShell
      title="Jahresinspektion planen"
      subtitle="Fahrzeug auswählen und automatisch einen Wartungsauftrag anlegen"
      steps={wizardSteps}
      currentStep={step > 2 ? 2 : step}
      onStepChange={setStep}
      loading={loadingData}
      error={loadError}
      onRetry={() => { setLoadingData(true); setLoadError(null); }}
    >
      {step === 1 && (
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">
            Für welches Fahrzeug soll die Jahresinspektion geplant werden?
          </p>
          <EntitySelectStep
            items={fahrzeuge.map(fz => ({
              id: fz.record_id,
              title: fz.fields.kennzeichen ?? 'Fahrzeug',
              subtitle: [fz.fields.marke, fz.fields.modell, fz.fields.baujahr?.toString()].filter(Boolean).join(' · '),
              icon: <IconCar size={18} className="text-primary" />,
              stats: kundenNameOf(fz) ? [{ label: 'Kunde', value: kundenNameOf(fz) }] : [],
            }))}
            onSelect={id => {
              const fz = fahrzeuge.find(f => f.record_id === id) ?? null;
              setSelectedFahrzeug(fz);
              if (fz) setStep(2);
            }}
            searchPlaceholder="Kennzeichen, Marke oder Modell …"
            emptyIcon={<IconCar size={32} />}
            emptyText="Keine Fahrzeuge vorhanden — bitte zuerst ein Fahrzeug anlegen."
          />
        </div>
      )}

      {step === 2 && selectedFahrzeug && (
        <div className="space-y-6">
          <div className="rounded-lg border bg-muted/30 px-4 py-3 text-sm">
            <span className="font-medium">{selectedFahrzeug.fields.kennzeichen}</span>
            {' '}· {[selectedFahrzeug.fields.marke, selectedFahrzeug.fields.modell].filter(Boolean).join(' ')}
            {kundenNameOf(selectedFahrzeug) && (
              <span className="text-muted-foreground"> · {kundenNameOf(selectedFahrzeug)}</span>
            )}
          </div>

          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="wunschtermin">Wunschtermin *</Label>
              <Input
                id="wunschtermin"
                type="datetime-local"
                value={wunschtermin}
                onChange={e => setWunschtermin(e.target.value)}
                required
              />
              <p className="text-xs text-muted-foreground">
                Es wird automatisch ein Auftrag „Jahresinspektion nach Herstellervorgabe" mit diesem Termin angelegt.
              </p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="zusatz">Zusätzliche Hinweise</Label>
              <Textarea
                id="zusatz"
                placeholder="z. B. Ölwechsel fällig, Reifenwechsel …"
                value={zusatzhinweise}
                onChange={e => setZusatzhinweise(e.target.value)}
                rows={3}
              />
            </div>
          </div>

          {saveError && (
            <p className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">{saveError}</p>
          )}

          <div className="flex gap-3 pt-2">
            <Button variant="outline" onClick={() => setStep(1)} disabled={saving}>
              ← Zurück
            </Button>
            <Button
              onClick={handleSubmit}
              disabled={!wunschtermin || saving}
              className="flex-1"
            >
              {saving ? 'Wird gespeichert …' : 'Inspektion & Auftrag anlegen'}
            </Button>
          </div>
        </div>
      )}

      {step === 3 && (
        <div className="flex flex-col items-center gap-6 py-8 text-center">
          <IconCircleCheck size={48} className="text-success" />
          <div>
            <h2 className="text-xl font-semibold">Jahresinspektion geplant!</h2>
            <p className="mt-2 text-sm text-muted-foreground">
              Die Inspektion für <strong>{selectedFahrzeug?.fields.kennzeichen}</strong> wurde gespeichert
              und der Auftrag <strong>{createdAuftragNr}</strong> angelegt.
            </p>
          </div>
          <div className="flex gap-3">
            <Button variant="outline" onClick={() => navigate('/')}>
              Zum Dashboard
            </Button>
            <Button onClick={() => {
              setStep(1);
              setSelectedFahrzeug(null);
              setWunschtermin('');
              setZusatzhinweise('');
              setCreatedAuftragNr('');
            }}>
              Weitere Inspektion planen
            </Button>
          </div>
        </div>
      )}
    </IntentWizardShell>
  );
}
