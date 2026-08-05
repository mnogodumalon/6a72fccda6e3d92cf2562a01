/**
 * JahresinspektionIntent — Geführter Ablauf „Jahresinspektion planen".
 *
 * Schritte:
 *   1. Fahrzeug auswählen (mit Kundeninfo)
 *   2. Wunschtermin festlegen → Auftrag mit „Jahresinspektion nach Herstellervorgabe" anlegen
 *   3. Bestätigung
 */
import { useState, useMemo } from 'react';
import { useDashboardData } from '@/hooks/useDashboardData';
import { LivingAppsService, createRecordUrl, extractRecordId } from '@/services/livingAppsService';
import { APP_IDS } from '@/types/app';
import type { Fahrzeuge } from '@/types/app';
import { formatDate } from '@/lib/formatters';
import { enrichFahrzeuge } from '@/lib/enrich';
import { IconCar, IconCalendarPlus, IconCheck, IconChevronRight, IconSearch } from '@tabler/icons-react';
import { format } from 'date-fns';

type Step = 'fahrzeug' | 'termin' | 'bestaetigung';

export default function JahresinspektionIntent() {
  const { kunden, fahrzeuge, auftraege, kundenMap, loading, error, fetchAll } = useDashboardData();
  const enrichedFahrzeuge = enrichFahrzeuge(fahrzeuge, { kundenMap });

  const [step, setStep] = useState<Step>('fahrzeug');
  const [selectedFahrzeug, setSelectedFahrzeug] = useState<Fahrzeuge | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [wunschtermin, setWunschtermin] = useState('');
  const [auftragsnummer, setAuftragsnummer] = useState('');
  const [zusatzhinweise, setZusatzhinweise] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [createdAuftragNr, setCreatedAuftragNr] = useState<string | null>(null);

  const filteredFahrzeuge = useMemo(() => {
    const q = searchQuery.toLowerCase();
    return enrichedFahrzeuge.filter(f =>
      !q ||
      (f.fields.kennzeichen ?? '').toLowerCase().includes(q) ||
      (f.fields.marke ?? '').toLowerCase().includes(q) ||
      (f.fields.modell ?? '').toLowerCase().includes(q) ||
      (f.kundeName ?? '').toLowerCase().includes(q)
    );
  }, [enrichedFahrzeuge, searchQuery]);

  const handleSelectFahrzeug = (f: Fahrzeuge) => {
    setSelectedFahrzeug(f);
    // Generate Auftragsnummer suggestion
    const next = auftraege.length + 1;
    setAuftragsnummer(`A-${String(next).padStart(4, '0')}`);
    setStep('termin');
  };

  const handleSubmit = async () => {
    if (!selectedFahrzeug || !wunschtermin || !auftragsnummer) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      // 1. Jahresinspektion planen anlegen
      const kundeId = extractRecordId(selectedFahrzeug.fields.kunde);
      await LivingAppsService.createJahresinspektionPlanenEntry({
        fahrzeug: createRecordUrl(APP_IDS.FAHRZEUGE, selectedFahrzeug.record_id),
        wunschtermin,
        zusatzhinweise: zusatzhinweise || undefined,
      });
      // 2. Auftrag anlegen
      const auftragFields: Record<string, unknown> = {
        auftragsnummer,
        arbeitsbeschreibung: 'Jahresinspektion nach Herstellervorgabe',
        status: 'offen',
        fahrzeug: createRecordUrl(APP_IDS.FAHRZEUGE, selectedFahrzeug.record_id),
        geplanter_termin: wunschtermin,
      };
      if (kundeId) {
        auftragFields.kunde = createRecordUrl(APP_IDS.KUNDEN, kundeId);
      }
      await LivingAppsService.createAuftraegeEntry(auftragFields as Parameters<typeof LivingAppsService.createAuftraegeEntry>[0]);
      setCreatedAuftragNr(auftragsnummer);
      fetchAll();
      setStep('bestaetigung');
    } catch (e) {
      setSubmitError(e instanceof Error ? e.message : 'Fehler beim Anlegen. Bitte erneut versuchen.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleReset = () => {
    setStep('fahrzeug');
    setSelectedFahrzeug(null);
    setSearchQuery('');
    setWunschtermin('');
    setAuftragsnummer('');
    setZusatzhinweise('');
    setSubmitError(null);
    setCreatedAuftragNr(null);
  };

  if (loading) {
    return (
      <div className="flex min-h-[200px] items-center justify-center">
        <div className="text-sm text-muted-foreground">Daten werden geladen…</div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">
        Fehler beim Laden der Daten: {error.message}
      </div>
    );
  }

  const selectedEnriched = selectedFahrzeug
    ? enrichedFahrzeuge.find(e => e.record_id === selectedFahrzeug.record_id)
    : null;

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Jahresinspektion planen</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Wähle ein Fahrzeug und lege automatisch Inspection + Auftrag an.
        </p>
      </div>

      {/* Stepper */}
      <div className="flex items-center gap-2 text-sm">
        {(['fahrzeug', 'termin', 'bestaetigung'] as Step[]).map((s, i, arr) => (
          <div key={s} className="flex items-center gap-2">
            <div className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${
              s === step ? 'bg-primary text-primary-foreground' :
              (arr.indexOf(step) > i) ? 'bg-success text-success-foreground' :
              'bg-muted text-muted-foreground'
            }`}>
              {arr.indexOf(step) > i ? <IconCheck size={14} /> : i + 1}
            </div>
            <span className={s === step ? 'font-medium' : 'text-muted-foreground'}>
              {s === 'fahrzeug' ? 'Fahrzeug' : s === 'termin' ? 'Termin & Auftrag' : 'Bestätigung'}
            </span>
            {i < arr.length - 1 && <IconChevronRight size={16} className="shrink-0 text-muted-foreground" />}
          </div>
        ))}
      </div>

      {/* Step 1: Fahrzeug auswählen */}
      {step === 'fahrzeug' && (
        <div className="space-y-4">
          <div className="relative">
            <IconSearch size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <input
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="Kennzeichen, Marke, Modell oder Kundenname…"
              className="w-full rounded-md border border-input bg-background py-2 pl-9 pr-4 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
            />
          </div>

          {filteredFahrzeuge.length === 0 ? (
            <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-border p-8 text-center">
              <IconCar size={40} className="text-muted-foreground" stroke={1.5} />
              <p className="text-sm text-muted-foreground">Kein Fahrzeug gefunden.</p>
            </div>
          ) : (
            <div className="divide-y divide-border overflow-hidden rounded-xl border border-border">
              {filteredFahrzeuge.map(f => (
                <button
                  key={f.record_id}
                  onClick={() => handleSelectFahrzeug(f)}
                  className="flex w-full items-center gap-4 px-4 py-3 text-left transition-colors hover:bg-muted/50"
                >
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/10">
                    <IconCar size={20} className="text-primary" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{f.fields.kennzeichen}</p>
                    <p className="truncate text-sm text-muted-foreground">
                      {[f.fields.marke, f.fields.modell, f.fields.baujahr].filter(Boolean).join(' · ')}
                      {f.kundeName ? ` · ${f.kundeName}` : ''}
                    </p>
                    {f.fields.letzte_inspektion && (
                      <p className="text-xs text-muted-foreground">
                        Letzte Inspektion: {formatDate(f.fields.letzte_inspektion)}
                      </p>
                    )}
                  </div>
                  <IconChevronRight size={16} className="shrink-0 text-muted-foreground" />
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Step 2: Termin & Auftragsdaten */}
      {step === 'termin' && selectedFahrzeug && (
        <div className="space-y-4">
          {/* Ausgewähltes Fahrzeug */}
          <div className="flex items-center gap-3 rounded-xl bg-primary/5 p-4">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/15">
              <IconCar size={20} className="text-primary" />
            </div>
            <div>
              <p className="font-semibold">{selectedFahrzeug.fields.kennzeichen}</p>
              <p className="text-sm text-muted-foreground">
                {[selectedFahrzeug.fields.marke, selectedFahrzeug.fields.modell].filter(Boolean).join(' ')}
                {selectedEnriched?.kundeName ? ` · ${selectedEnriched.kundeName}` : ''}
              </p>
            </div>
            <button
              onClick={() => setStep('fahrzeug')}
              className="ml-auto text-xs text-muted-foreground underline-offset-2 hover:underline"
            >
              Ändern
            </button>
          </div>

          {/* Auftragsnummer */}
          <div className="space-y-1">
            <label className="text-sm font-medium">Auftragsnummer *</label>
            <input
              type="text"
              value={auftragsnummer}
              onChange={e => setAuftragsnummer(e.target.value)}
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
              placeholder="z. B. A-0042"
            />
          </div>

          {/* Wunschtermin */}
          <div className="space-y-1">
            <label className="text-sm font-medium">Wunschtermin *</label>
            <input
              type="datetime-local"
              value={wunschtermin}
              onChange={e => setWunschtermin(e.target.value)}
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
            />
            <p className="text-xs text-muted-foreground">
              Es wird automatisch ein Auftrag „Jahresinspektion nach Herstellervorgabe" angelegt.
            </p>
          </div>

          {/* Zusatzhinweise */}
          <div className="space-y-1">
            <label className="text-sm font-medium">Zusätzliche Hinweise</label>
            <textarea
              value={zusatzhinweise}
              onChange={e => setZusatzhinweise(e.target.value)}
              rows={3}
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
              placeholder="Besondere Wünsche oder Informationen zur Inspektion…"
            />
          </div>

          {submitError && (
            <div className="rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
              {submitError}
            </div>
          )}

          <div className="flex gap-3">
            <button
              onClick={() => setStep('fahrzeug')}
              className="rounded-md border border-border px-4 py-2 text-sm font-medium transition-colors hover:bg-muted"
            >
              Zurück
            </button>
            <button
              onClick={() => void handleSubmit()}
              disabled={!wunschtermin || !auftragsnummer || submitting}
              className="flex flex-1 items-center justify-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-50"
            >
              <IconCalendarPlus size={16} className="shrink-0" />
              {submitting ? 'Wird angelegt…' : 'Inspektion & Auftrag anlegen'}
            </button>
          </div>
        </div>
      )}

      {/* Step 3: Bestätigung */}
      {step === 'bestaetigung' && (
        <div className="flex flex-col items-center gap-6 rounded-xl border border-success/30 bg-success/5 p-8 text-center">
          <div className="flex h-16 w-16 items-center justify-center rounded-full bg-success/15">
            <IconCheck size={32} className="text-success" />
          </div>
          <div>
            <p className="text-lg font-semibold">Inspektion geplant!</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Auftrag <strong>{createdAuftragNr}</strong> wurde für{' '}
              <strong>{selectedFahrzeug?.fields.kennzeichen}</strong> angelegt.
            </p>
            {wunschtermin && (
              <p className="mt-1 text-sm text-muted-foreground">
                Termin: {formatDate(wunschtermin)}
              </p>
            )}
          </div>
          <div className="flex gap-3">
            <button
              onClick={handleReset}
              className="rounded-md border border-border px-4 py-2 text-sm font-medium transition-colors hover:bg-muted"
            >
              Weitere Inspektion planen
            </button>
            <a
              href="#/auftraege"
              className="flex items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground"
            >
              Zu den Aufträgen
            </a>
          </div>
        </div>
      )}
    </div>
  );
}
