/**
 * Rechnung PDF erstellen — 2-Schritt-Wizard.
 * Steps: 1) Rechnung wählen (offen|bezahlt|überfällig) → 2) PDF-Inhalt generieren & als RechnungsPdfErstellen-Eintrag speichern.
 * Reads: rechnungen, kunden (via kundenMap). Writes: rechnungs_pdf_erstellen (createRechnungsPdfErstellenEntry).
 * Composes: IntentWizardShell, EntitySelectStep, StatusBadge.
 */
import { useState } from 'react';
import { format } from 'date-fns';
import { IconFileText, IconCheck } from '@tabler/icons-react';
import { IntentWizardShell } from '@/components/blocks/IntentWizardShell';
import { EntitySelectStep } from '@/components/blocks/EntitySelectStep';
import { StatusBadge } from '@/components/blocks/StatusBadge';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { useDashboardData } from '@/hooks/useDashboardData';
import { LivingAppsService, createRecordUrl, extractRecordId } from '@/services/livingAppsService';
import { APP_IDS } from '@/types/app';
import { formatDate, formatCurrency } from '@/lib/formatters';
import type { Rechnungen } from '@/types/app';

export default function RechnungPdfErstellenPage() {
  const { rechnungen, kundenMap, loading, error, fetchAll } = useDashboardData();

  const [step, setStep] = useState(1);
  const [selectedRechnungId, setSelectedRechnungId] = useState<string | null>(null);
  const [anmerkungen, setAnmerkungen] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedPdfId, setSavedPdfId] = useState<string | null>(null);

  // Step 1: eligible rechnungen (not storniert)
  const eligibleRechnungen = rechnungen.filter(
    (r) => r.fields.status?.key !== 'storniert'
  );

  const selectedRechnung: Rechnungen | undefined = selectedRechnungId
    ? rechnungen.find((r) => r.record_id === selectedRechnungId)
    : undefined;

  const kundeId = selectedRechnung
    ? extractRecordId(selectedRechnung.fields.kunde)
    : null;
  const kunde = kundeId ? kundenMap.get(kundeId) : undefined;
  const kundeName = kunde
    ? [kunde.fields.vorname, kunde.fields.nachname].filter(Boolean).join(' ') || '—'
    : '—';

  function buildRechnungstext(r: Rechnungen, kName: string): string {
    const parts = [
      `Rechnungsnummer: ${r.fields.rechnungsnummer ?? '—'}`,
      `Kundenname: ${kName}`,
      `Nettobetrag: ${r.fields.nettobetrag != null ? formatCurrency(r.fields.nettobetrag) : '—'}`,
      `MwSt-Satz: ${r.fields.mwst_satz?.label ?? '—'}`,
      `Bruttobetrag: ${r.fields.bruttobetrag != null ? formatCurrency(r.fields.bruttobetrag) : '—'}`,
      `Fälligkeitsdatum: ${r.fields.faelligkeitsdatum ? formatDate(r.fields.faelligkeitsdatum) : '—'}`,
    ];
    return parts.join(' | ');
  }

  async function handleSavePdf() {
    if (!selectedRechnungId || !selectedRechnung) return;

    // Idempotency guard: don't create a second record on retry
    let pid = savedPdfId;
    if (pid) return; // already saved

    setSaving(true);
    setSaveError(null);
    try {
      const rechnungstext = buildRechnungstext(selectedRechnung, kundeName);
      const combinedAnmerkungen =
        (anmerkungen ? anmerkungen + ' | ' : '') + 'PDF-Inhalt: ' + rechnungstext;

      const result = await LivingAppsService.createRechnungsPdfErstellenEntry({
        rechnung: createRecordUrl(APP_IDS.RECHNUNGEN, selectedRechnungId),
        erstellt_am: format(new Date(), 'yyyy-MM-dd'),
        erstellt_von: 'System',
        anmerkungen: combinedAnmerkungen,
      });
      pid = result.record_id;
      setSavedPdfId(pid);
      fetchAll();
    } catch (e) {
      setSaveError(
        e instanceof Error ? e.message : 'Unbekannter Fehler beim Speichern.'
      );
    } finally {
      setSaving(false);
    }
  }

  function handleReset() {
    setSelectedRechnungId(null);
    setAnmerkungen('');
    setSaveError(null);
    setSavedPdfId(null);
    setStep(1);
  }

  return (
    <IntentWizardShell
      title="Rechnung PDF erstellen"
      subtitle="Wähle eine Rechnung und speichere den PDF-Inhalt als Eintrag."
      steps={[{ label: 'Rechnung' }, { label: 'PDF speichern' }]}
      currentStep={step}
      onStepChange={setStep}
      loading={loading}
      error={error}
      onRetry={fetchAll}
    >
      {/* ── Schritt 1: Rechnung wählen ─────────────────────────────── */}
      {step === 1 && (
        <EntitySelectStep
          items={eligibleRechnungen.map((r) => ({
            id: r.record_id,
            title: r.fields.rechnungsnummer ?? '(ohne Nummer)',
            subtitle: [
              r.fields.rechnungsdatum ? formatDate(r.fields.rechnungsdatum) : null,
              r.fields.bruttobetrag != null ? formatCurrency(r.fields.bruttobetrag) : null,
            ]
              .filter(Boolean)
              .join(' · '),
            status: r.fields.status
              ? { key: r.fields.status.key, label: r.fields.status.label }
              : undefined,
            icon: <IconFileText size={20} className="text-primary" />,
          }))}
          onSelect={(id) => {
            setSelectedRechnungId(id);
            setSavedPdfId(null);
            setSaveError(null);
            setAnmerkungen('');
            setStep(2);
          }}
          searchPlaceholder="Rechnungsnummer suchen …"
          emptyText="Keine offenen Rechnungen gefunden."
          emptyIcon={<IconFileText size={32} className="text-muted-foreground" />}
        />
      )}

      {/* ── Schritt 2: PDF erstellen & speichern ───────────────────── */}
      {step === 2 && (
        selectedRechnung ? (
          <div className="space-y-6 max-w-lg">
            {/* Zusammenfassung */}
            <div className="rounded-2xl border bg-card p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-semibold text-foreground">
                  {selectedRechnung.fields.rechnungsnummer ?? '(ohne Nummer)'}
                </h2>
                {selectedRechnung.fields.status && (
                  <StatusBadge
                    statusKey={selectedRechnung.fields.status.key}
                    label={selectedRechnung.fields.status.label}
                  />
                )}
              </div>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
                <dt className="text-muted-foreground">Kunde</dt>
                <dd className="text-foreground font-medium truncate">{kundeName}</dd>

                <dt className="text-muted-foreground">Rechnungsdatum</dt>
                <dd className="text-foreground">
                  {selectedRechnung.fields.rechnungsdatum
                    ? formatDate(selectedRechnung.fields.rechnungsdatum)
                    : '—'}
                </dd>

                <dt className="text-muted-foreground">Fälligkeitsdatum</dt>
                <dd className="text-foreground">
                  {selectedRechnung.fields.faelligkeitsdatum
                    ? formatDate(selectedRechnung.fields.faelligkeitsdatum)
                    : '—'}
                </dd>

                <dt className="text-muted-foreground">Nettobetrag</dt>
                <dd className="text-foreground">
                  {selectedRechnung.fields.nettobetrag != null
                    ? formatCurrency(selectedRechnung.fields.nettobetrag)
                    : '—'}
                </dd>

                <dt className="text-muted-foreground">MwSt-Satz</dt>
                <dd className="text-foreground">
                  {selectedRechnung.fields.mwst_satz?.label ?? '—'}
                </dd>

                <dt className="text-muted-foreground">Bruttobetrag</dt>
                <dd className="text-foreground font-semibold">
                  {selectedRechnung.fields.bruttobetrag != null
                    ? formatCurrency(selectedRechnung.fields.bruttobetrag)
                    : '—'}
                </dd>
              </dl>
            </div>

            {/* Anmerkungen */}
            {!savedPdfId && (
              <div className="space-y-2">
                <Label htmlFor="anmerkungen">Anmerkungen (optional)</Label>
                <Textarea
                  id="anmerkungen"
                  value={anmerkungen}
                  onChange={(e) => setAnmerkungen(e.target.value)}
                  placeholder="Zusätzliche Hinweise zum PDF-Eintrag …"
                  rows={3}
                  disabled={saving}
                />
              </div>
            )}

            {/* Fehlermeldung */}
            {saveError && (
              <p className="text-sm text-destructive rounded-lg bg-destructive/10 px-4 py-2">
                {saveError}
              </p>
            )}

            {/* Erfolg */}
            {savedPdfId ? (
              <div className="rounded-2xl border bg-card p-5 space-y-4 text-center">
                <div className="flex justify-center">
                  <span className="inline-flex items-center justify-center rounded-full bg-primary/10 p-3">
                    <IconCheck size={28} className="text-primary" />
                  </span>
                </div>
                <p className="font-semibold text-foreground">
                  PDF-Eintrag erfolgreich gespeichert!
                </p>
                <p className="text-sm text-muted-foreground">
                  Der Rechnungsinhalt wurde als Eintrag hinterlegt.
                </p>
                <div className="flex flex-wrap gap-3 justify-center pt-1">
                  <Button variant="outline" onClick={handleReset}>
                    Weiteres PDF erstellen
                  </Button>
                  <a href="#/">
                    <Button>Zurück zum Dashboard</Button>
                  </a>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap gap-3">
                <Button
                  variant="outline"
                  onClick={() => setStep(1)}
                  disabled={saving}
                >
                  Rechnung ändern
                </Button>
                <Button onClick={handleSavePdf} disabled={saving}>
                  {saving ? 'Wird gespeichert …' : 'PDF speichern'}
                </Button>
              </div>
            )}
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
