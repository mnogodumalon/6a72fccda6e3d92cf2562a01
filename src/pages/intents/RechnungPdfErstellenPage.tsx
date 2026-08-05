/**
 * Rechnung PDF erstellen — 3-Schritt-Wizard.
 * Steps: 1) Rechnung auswählen (offen/überfällig) → 2) Vorschau & Anmerkungen → 3) Speichern & PDF erzeugen.
 * Reads: rechnungen, kundenMap. Writes: rechnungs_pdf_erstellen (createRechnungsPdfErstellenEntry, updateRechnungsPdfErstellenEntry).
 * Composes: IntentWizardShell, EntitySelectStep, StatusBadge.
 */

import { useState } from 'react';
import { format } from 'date-fns';
import { IconFileInvoice, IconAlertCircle } from '@tabler/icons-react';
import { IntentWizardShell } from '@/components/blocks/IntentWizardShell';
import { EntitySelectStep } from '@/components/blocks/EntitySelectStep';
import { StatusBadge } from '@/components/blocks/StatusBadge';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { useDashboardData } from '@/hooks/useDashboardData';
import { LivingAppsService, createRecordUrl, extractRecordId } from '@/services/livingAppsService';
import { APP_IDS } from '@/types/app';
import type { Rechnungen } from '@/types/app';
import { formatDate } from '@/lib/formatters';

const WIZARD_STEPS = [
  { label: 'Rechnung wählen' },
  { label: 'Vorschau' },
  { label: 'Speichern' },
];

export default function RechnungPdfErstellenPage() {
  const { rechnungen, kundenMap, loading, error, fetchAll } = useDashboardData();

  const [step, setStep] = useState(1);
  const [selectedRechnung, setSelectedRechnung] = useState<Rechnungen | null>(null);
  const [anmerkungen, setAnmerkungen] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedId, setSavedId] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  // Only eligible invoices: offen or ueberfaellig
  const eligibleRechnungen = rechnungen.filter(
    r => r.fields.status?.key === 'offen' || r.fields.status?.key === 'ueberfaellig',
  );

  const handleSelectRechnung = (id: string) => {
    const found = rechnungen.find(r => r.record_id === id) ?? null;
    setSelectedRechnung(found);
    setStep(2);
  };

  const getKundenName = (rechnung: Rechnungen): string => {
    const kundeId = extractRecordId(rechnung.fields.kunde);
    if (!kundeId) return '—';
    const kunde = kundenMap.get(kundeId);
    if (!kunde) return '—';
    const { vorname, nachname } = kunde.fields;
    return [vorname, nachname].filter(Boolean).join(' ') || '—';
  };

  const handleSave = async () => {
    if (!selectedRechnung) return;
    setSaving(true);
    setSaveError(null);

    try {
      const r = selectedRechnung.fields;
      const rechnungsnummer = r.rechnungsnummer ?? '';
      const kundenName = getKundenName(selectedRechnung);
      const rechnungsdatum = r.rechnungsdatum ?? '';
      const faelligkeitsdatum = r.faelligkeitsdatum ?? '';
      const nettobetrag = r.nettobetrag ?? 0;
      const mwst_satz_label = r.mwst_satz?.label ?? '';
      const bruttobetrag = r.bruttobetrag ?? 0;

      const html =
        '<html><body style="font-family:sans-serif;padding:32px"><h1>Rechnung ' +
        rechnungsnummer +
        '</h1><p>Kunde: ' +
        kundenName +
        '</p><p>Datum: ' +
        formatDate(rechnungsdatum) +
        '</p><p>Fällig: ' +
        formatDate(faelligkeitsdatum) +
        '</p><hr/><p>Netto: ' +
        nettobetrag +
        ' EUR</p><p>MwSt.: ' +
        mwst_satz_label +
        '</p><p><b>Brutto: ' +
        bruttobetrag +
        ' EUR</b></p></body></html>';

      const blob = new Blob([html], { type: 'text/html' });
      const file = new File([blob], 'Rechnung-' + rechnungsnummer + '.html', { type: 'text/html' });

      // Idempotency guard: only create the record once
      let pid = savedId;
      if (!pid) {
        const result = await LivingAppsService.createRechnungsPdfErstellenEntry({
          rechnung: createRecordUrl(APP_IDS.RECHNUNGEN, selectedRechnung.record_id),
          erstellt_am: format(new Date(), 'yyyy-MM-dd'),
          erstellt_von: 'System',
          anmerkungen: anmerkungen.trim() || undefined,
        });
        pid = result.record_id;
        setSavedId(pid);
      }

      await LivingAppsService.updateRechnungsPdfErstellenEntry(pid, { pdf_datei: file as unknown as string });

      await fetchAll();
      setDone(true);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Unbekannter Fehler');
    } finally {
      setSaving(false);
    }
  };

  const handleReset = () => {
    setStep(1);
    setSelectedRechnung(null);
    setAnmerkungen('');
    setSaveError(null);
    setSavedId(null);
    setDone(false);
  };

  if (done) {
    return (
      <IntentWizardShell
        title="Rechnung PDF erstellen"
        subtitle="PDF wurde erfolgreich erzeugt und gespeichert"
        steps={WIZARD_STEPS}
        currentStep={3}
        onStepChange={setStep}
        loading={false}
        error={null}
        onRetry={fetchAll}
      >
        <div className="flex flex-col items-center justify-center py-16 space-y-6">
          <div className="rounded-full bg-primary/10 p-6">
            <IconFileInvoice size={48} className="text-primary" />
          </div>
          <div className="text-center space-y-2">
            <h2 className="text-xl font-semibold">PDF erstellt und gespeichert</h2>
            <p className="text-sm text-muted-foreground">
              Das PDF für Rechnung{' '}
              <span className="font-medium">{selectedRechnung?.fields.rechnungsnummer}</span> wurde
              erfolgreich gespeichert.
            </p>
          </div>
          <div className="flex flex-col sm:flex-row gap-3">
            <Button onClick={handleReset} variant="outline">
              Neues PDF erstellen
            </Button>
            <Button asChild>
              <a href="#/">Zurück zum Dashboard</a>
            </Button>
          </div>
        </div>
      </IntentWizardShell>
    );
  }

  return (
    <IntentWizardShell
      title="Rechnung PDF erstellen"
      subtitle="Rechnung auswählen, prüfen und als PDF speichern"
      steps={WIZARD_STEPS}
      currentStep={step}
      onStepChange={setStep}
      loading={loading}
      error={error}
      onRetry={fetchAll}
    >
      {/* ── Schritt 1: Rechnung auswählen ───────────────────────────── */}
      {step === 1 && (
        <EntitySelectStep
          items={eligibleRechnungen.map(r => ({
            id: r.record_id,
            title: r.fields.rechnungsnummer ?? '—',
            subtitle: [
              r.fields.rechnungsdatum ? formatDate(r.fields.rechnungsdatum) : null,
              r.fields.bruttobetrag != null
                ? r.fields.bruttobetrag.toLocaleString('de-DE', { style: 'currency', currency: 'EUR' })
                : null,
            ]
              .filter(Boolean)
              .join(' · '),
            status: r.fields.status
              ? { key: r.fields.status.key, label: r.fields.status.label }
              : undefined,
            icon: <IconFileInvoice size={20} className="text-primary" />,
          }))}
          onSelect={handleSelectRechnung}
          searchPlaceholder="Rechnungsnummer suchen …"
          emptyText="Keine offenen oder überfälligen Rechnungen gefunden"
          emptyIcon={<IconAlertCircle size={40} className="text-muted-foreground" />}
        />
      )}

      {/* ── Schritt 2: Vorschau & Anmerkungen ───────────────────────── */}
      {step === 2 && (
        selectedRechnung ? (
          <div className="space-y-6 max-w-lg mx-auto">
            <div className="rounded-2xl border bg-card p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-semibold">
                  Rechnung {selectedRechnung.fields.rechnungsnummer ?? '—'}
                </h2>
                {selectedRechnung.fields.status && (
                  <StatusBadge
                    statusKey={selectedRechnung.fields.status.key}
                    label={selectedRechnung.fields.status.label}
                  />
                )}
              </div>

              <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
                <dt className="text-muted-foreground">Kunde</dt>
                <dd className="font-medium truncate">{getKundenName(selectedRechnung)}</dd>

                <dt className="text-muted-foreground">Rechnungsdatum</dt>
                <dd>{selectedRechnung.fields.rechnungsdatum ? formatDate(selectedRechnung.fields.rechnungsdatum) : '—'}</dd>

                <dt className="text-muted-foreground">Fällig am</dt>
                <dd>{selectedRechnung.fields.faelligkeitsdatum ? formatDate(selectedRechnung.fields.faelligkeitsdatum) : '—'}</dd>

                <dt className="text-muted-foreground">Nettobetrag</dt>
                <dd>
                  {selectedRechnung.fields.nettobetrag != null
                    ? selectedRechnung.fields.nettobetrag.toLocaleString('de-DE', {
                        style: 'currency',
                        currency: 'EUR',
                      })
                    : '—'}
                </dd>

                <dt className="text-muted-foreground">MwSt.-Satz</dt>
                <dd>{selectedRechnung.fields.mwst_satz?.label ?? '—'}</dd>

                <dt className="text-muted-foreground font-semibold">Bruttobetrag</dt>
                <dd className="font-semibold">
                  {selectedRechnung.fields.bruttobetrag != null
                    ? selectedRechnung.fields.bruttobetrag.toLocaleString('de-DE', {
                        style: 'currency',
                        currency: 'EUR',
                      })
                    : '—'}
                </dd>
              </dl>
            </div>

            <div className="space-y-2">
              <Label htmlFor="anmerkungen">Anmerkungen (optional)</Label>
              <Textarea
                id="anmerkungen"
                value={anmerkungen}
                onChange={e => setAnmerkungen(e.target.value)}
                placeholder="Interne Notizen oder Hinweise zum PDF …"
                rows={3}
              />
            </div>

            <div className="flex flex-col sm:flex-row gap-3 pt-2">
              <Button variant="outline" onClick={() => setStep(1)} className="sm:w-auto w-full">
                Zurück
              </Button>
              <Button onClick={() => setStep(3)} className="sm:flex-1 w-full">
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

      {/* ── Schritt 3: Speichern ────────────────────────────────────── */}
      {step === 3 && (
        selectedRechnung ? (
          <div className="space-y-6 max-w-lg mx-auto">
            <div className="rounded-2xl border bg-secondary/40 p-6 space-y-3">
              <h2 className="text-base font-semibold">Bereit zum Speichern</h2>
              <p className="text-sm text-muted-foreground">
                Ein HTML-Dokument für Rechnung{' '}
                <span className="font-medium">{selectedRechnung.fields.rechnungsnummer}</span> wird
                erzeugt und als Datei gespeichert.
              </p>
              {anmerkungen.trim() && (
                <div className="rounded-xl bg-card border p-3 text-sm">
                  <span className="text-muted-foreground">Anmerkungen: </span>
                  {anmerkungen.trim()}
                </div>
              )}
            </div>

            {saveError && (
              <div className="rounded-xl border border-destructive/40 bg-destructive/10 p-4 flex gap-3 items-start text-sm text-destructive">
                <IconAlertCircle size={16} className="shrink-0 mt-0.5" />
                <span>{saveError}</span>
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-3">
              <Button variant="outline" onClick={() => setStep(2)} disabled={saving} className="sm:w-auto w-full">
                Zurück
              </Button>
              <Button onClick={handleSave} disabled={saving} className="sm:flex-1 w-full">
                {saving ? 'Wird gespeichert …' : 'PDF erstellen und speichern'}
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
    </IntentWizardShell>
  );
}
