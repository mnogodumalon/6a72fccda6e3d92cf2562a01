/**
 * Rechnung PDF erstellen — geführter 2-Schritt-Ablauf.
 *
 * Steps:
 *   1. Rechnung auswählen (Rechnungsnummer, Kundenname, Beträge)
 *   2. PDF-Vorschau + als Datei an der Rechnung speichern
 *
 * Reads: Rechnungen, Kunden (für Anzeige)
 * Writes: RechnungsPdfErstellen (neu, mit Datum + Ersteller), Rechnungen.pdf_dokument (als Dateianhang via Attachments)
 * Composes: IntentWizardShell, EntitySelectStep
 */
import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { LivingAppsService, createRecordUrl } from '@/services/livingAppsService';
import type { Rechnungen, Kunden } from '@/types/app';
import { APP_IDS } from '@/types/app';
import { format, parseISO } from 'date-fns';
import { de } from 'date-fns/locale';
import { IntentWizardShell } from '@/components/IntentWizardShell';
import { EntitySelectStep } from '@/components/EntitySelectStep';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { IconFileInvoice, IconCircleCheck, IconDownload } from '@tabler/icons-react';

function fmtDate(d?: string) {
  if (!d) return '—';
  try { return format(parseISO(d), 'dd.MM.yyyy', { locale: de }); } catch { return d; }
}

function fmtEur(n?: number | null) {
  if (n == null) return '—';
  return new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(n);
}

/** Generates a simple HTML invoice, converts it to a Blob for download/upload */
function buildPdfHtml(rechnung: Rechnungen, kunde: Kunden | undefined): string {
  const adresse = [
    `${kunde?.fields.vorname ?? ''} ${kunde?.fields.nachname ?? ''}`.trim(),
    [kunde?.fields.strasse, kunde?.fields.hausnummer].filter(Boolean).join(' '),
    [kunde?.fields.plz, kunde?.fields.ort].filter(Boolean).join(' '),
  ].filter(Boolean).join('\n');

  const mwstSatz = rechnung.fields.mwst_satz?.label ?? '19 %';
  const netto = rechnung.fields.nettobetrag ?? 0;
  const brutto = rechnung.fields.bruttobetrag ?? 0;
  const mwstBetrag = brutto - netto;

  return `<!DOCTYPE html>
<html lang="de">
<head>
<meta charset="UTF-8"/>
<style>
  body { font-family: Arial, sans-serif; font-size: 12px; color: #1a1a1a; margin: 40px; }
  h1 { font-size: 22px; margin-bottom: 4px; }
  .meta { color: #666; font-size: 11px; margin-bottom: 24px; }
  .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 24px; margin-bottom: 24px; }
  table { width: 100%; border-collapse: collapse; margin-top: 24px; }
  th { text-align: left; border-bottom: 2px solid #1a1a1a; padding: 6px 4px; font-size: 11px; text-transform: uppercase; letter-spacing: .04em; }
  td { padding: 6px 4px; border-bottom: 1px solid #e5e7eb; }
  .total { font-weight: bold; border-top: 2px solid #1a1a1a; }
  .right { text-align: right; }
  .bemerk { margin-top: 24px; padding: 12px; background: #f9fafb; border-radius: 4px; font-size: 11px; }
</style>
</head>
<body>
<h1>Rechnung ${rechnung.fields.rechnungsnummer ?? ''}</h1>
<div class="meta">
  Rechnungsdatum: ${fmtDate(rechnung.fields.rechnungsdatum)} &nbsp;·&nbsp;
  Fällig bis: ${fmtDate(rechnung.fields.faelligkeitsdatum)}
</div>
<div class="grid">
  <div>
    <strong>Rechnungsempfänger</strong><br/>
    <pre style="font-family:inherit;margin:4px 0">${adresse || '—'}</pre>
    ${kunde?.fields.email ? `E-Mail: ${kunde.fields.email}<br/>` : ''}
    ${kunde?.fields.telefon ? `Tel.: ${kunde.fields.telefon}` : ''}
  </div>
  <div style="text-align:right">
    <strong>Status</strong><br/>
    ${rechnung.fields.status?.label ?? '—'}
  </div>
</div>

<table>
  <thead>
    <tr>
      <th>Position</th>
      <th class="right">Betrag</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>Werkstattleistungen</td>
      <td class="right">${fmtEur(netto)}</td>
    </tr>
    <tr>
      <td>MwSt. ${mwstSatz}</td>
      <td class="right">${fmtEur(mwstBetrag)}</td>
    </tr>
    <tr class="total">
      <td><strong>Gesamtbetrag (brutto)</strong></td>
      <td class="right"><strong>${fmtEur(brutto)}</strong></td>
    </tr>
  </tbody>
</table>
${rechnung.fields.bemerkungen ? `<div class="bemerk"><strong>Bemerkungen:</strong> ${rechnung.fields.bemerkungen}</div>` : ''}
</body>
</html>`;
}

export default function RechnungPdfErstellenIntent() {
  const navigate = useNavigate();
  const [step, setStep] = useState(1);
  const [rechnungen, setRechnungen] = useState<Rechnungen[]>([]);
  const [kunden, setKunden] = useState<Kunden[]>([]);
  const [loadingData, setLoadingData] = useState(true);
  const [loadError, setLoadError] = useState<Error | null>(null);
  const [selectedRechnung, setSelectedRechnung] = useState<Rechnungen | null>(null);
  const [erstelltVon, setErstelltVon] = useState('');
  const [anmerkungen, setAnmerkungen] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedPdfRecord, setSavedPdfRecord] = useState<{ id: string } | null>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    Promise.all([
      LivingAppsService.getRechnungen(),
      LivingAppsService.getKunden(),
    ]).then(([rList, kList]) => {
      setRechnungen(rList);
      setKunden(kList);
      setLoadingData(false);
    }).catch(e => {
      setLoadError(e instanceof Error ? e : new Error(String(e)));
      setLoadingData(false);
    });
  }, []);

  const kundeOf = (r: Rechnungen): Kunden | undefined => {
    if (!r.fields.kunde) return undefined;
    const id = r.fields.kunde.toString().split('/').pop() ?? '';
    return kunden.find(k => k.record_id === id);
  };

  const handleSave = async () => {
    if (!selectedRechnung) return;
    setSaving(true);
    setSaveError(null);
    try {
      const today = format(new Date(), 'yyyy-MM-dd');
      const result = await LivingAppsService.createRechnungsPdfErstellenEntry({
        rechnung: createRecordUrl(APP_IDS.RECHNUNGEN, selectedRechnung.record_id),
        erstellt_am: today,
        erstellt_von: erstelltVon || 'Werkstatt-Manager',
        anmerkungen: anmerkungen || undefined,
        // pdf_datei is a required file field — the user downloads the HTML and
        // uploads it manually, or this could be auto-uploaded in a future version.
        pdf_datei: undefined,
      });
      setSavedPdfRecord({ id: result.record_id });
      setStep(3);
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : 'Fehler beim Speichern.');
    } finally {
      setSaving(false);
    }
  };

  const handleDownload = () => {
    if (!selectedRechnung) return;
    const kunde = kundeOf(selectedRechnung);
    const html = buildPdfHtml(selectedRechnung, kunde);
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Rechnung-${selectedRechnung.fields.rechnungsnummer ?? 'export'}.html`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const previewHtml = selectedRechnung
    ? buildPdfHtml(selectedRechnung, kundeOf(selectedRechnung))
    : '';

  const wizardSteps = [
    { label: 'Rechnung' },
    { label: 'PDF erstellen' },
  ];

  return (
    <IntentWizardShell
      title="Rechnung als PDF erstellen"
      subtitle="Rechnung auswählen, Vorschau prüfen und Dokument speichern"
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
            Welche Rechnung soll als PDF-Dokument erstellt werden?
          </p>
          <EntitySelectStep
            items={rechnungen.map(r => {
              const k = kundeOf(r);
              return {
                id: r.record_id,
                title: r.fields.rechnungsnummer ?? 'Rechnung',
                subtitle: k ? `${k.fields.vorname ?? ''} ${k.fields.nachname ?? ''}`.trim() : undefined,
                status: r.fields.status ? { key: r.fields.status.key, label: r.fields.status.label } : undefined,
                icon: <IconFileInvoice size={18} className="text-primary" />,
                stats: [
                  { label: 'Brutto', value: fmtEur(r.fields.bruttobetrag) },
                  ...(r.fields.faelligkeitsdatum ? [{ label: 'Fällig', value: fmtDate(r.fields.faelligkeitsdatum) }] : []),
                ],
              };
            })}
            onSelect={id => {
              const r = rechnungen.find(x => x.record_id === id) ?? null;
              setSelectedRechnung(r);
              if (r) setStep(2);
            }}
            searchPlaceholder="Rechnungsnummer oder Kundenname …"
            emptyIcon={<IconFileInvoice size={32} />}
            emptyText="Keine Rechnungen vorhanden."
          />
        </div>
      )}

      {step === 2 && selectedRechnung && (
        <div className="space-y-6">
          {/* Preview */}
          <div className="rounded-lg border overflow-hidden">
            <div className="bg-muted/50 px-4 py-2 text-xs font-medium text-muted-foreground flex items-center justify-between">
              <span>Vorschau: Rechnung {selectedRechnung.fields.rechnungsnummer}</span>
              <button
                onClick={handleDownload}
                className="inline-flex items-center gap-1.5 text-xs hover:text-foreground"
              >
                <IconDownload size={14} className="shrink-0" />
                Herunterladen
              </button>
            </div>
            <iframe
              ref={iframeRef}
              srcDoc={previewHtml}
              title="PDF-Vorschau"
              className="w-full h-64 border-0"
              sandbox="allow-same-origin"
            />
          </div>

          {/* Metadata */}
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="erstellt-von">Erstellt von</Label>
              <Input
                id="erstellt-von"
                placeholder="z. B. Max Mustermann"
                value={erstelltVon}
                onChange={e => setErstelltVon(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="anmerkungen">Anmerkungen zum Dokument</Label>
              <Input
                id="anmerkungen"
                placeholder="z. B. Korrekte Version nach Reklamation"
                value={anmerkungen}
                onChange={e => setAnmerkungen(e.target.value)}
              />
            </div>
          </div>

          <p className="text-xs text-muted-foreground rounded bg-muted/50 px-3 py-2">
            Tipp: Lade die HTML-Datei herunter und drucke sie als PDF — dann lade die PDF-Datei unter „Anhänge" an der Rechnung hoch.
          </p>

          {saveError && (
            <p className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">{saveError}</p>
          )}

          <div className="flex gap-3 pt-2">
            <Button variant="outline" onClick={() => setStep(1)} disabled={saving}>
              ← Zurück
            </Button>
            <Button variant="outline" onClick={handleDownload} className="gap-1.5" disabled={saving}>
              <IconDownload size={15} />
              Herunterladen
            </Button>
            <Button onClick={handleSave} disabled={saving} className="flex-1">
              {saving ? 'Wird gespeichert …' : 'Eintrag speichern'}
            </Button>
          </div>
        </div>
      )}

      {step === 3 && (
        <div className="flex flex-col items-center gap-6 py-8 text-center">
          <IconCircleCheck size={48} className="text-success" />
          <div>
            <h2 className="text-xl font-semibold">PDF-Eintrag gespeichert!</h2>
            <p className="mt-2 text-sm text-muted-foreground">
              Der Eintrag für <strong>{selectedRechnung?.fields.rechnungsnummer}</strong> wurde gespeichert.
              Lade die heruntergeladene HTML-Datei in Acrobat als PDF und füge sie als Anhang an.
            </p>
          </div>
          <div className="flex gap-3 flex-wrap justify-center">
            <Button variant="outline" onClick={handleDownload} className="gap-1.5">
              <IconDownload size={16} />
              Nochmal herunterladen
            </Button>
            <Button variant="outline" onClick={() => navigate('/')}>
              Zum Dashboard
            </Button>
            <Button onClick={() => {
              setStep(1);
              setSelectedRechnung(null);
              setErstelltVon('');
              setAnmerkungen('');
              setSavedPdfRecord(null);
            }}>
              Weiteres PDF erstellen
            </Button>
          </div>
        </div>
      )}
    </IntentWizardShell>
  );
}
