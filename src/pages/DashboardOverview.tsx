import { useMemo, useState, useCallback } from 'react';
import { format } from 'date-fns';
import { useDashboardData } from '@/hooks/useDashboardData';
import { enrichFahrzeuge, enrichAuftraege, enrichRechnungen, enrichJahresinspektionPlanen, enrichRechnungsPdfErstellen } from '@/lib/enrich';
import type { EnrichedAuftraege, EnrichedRechnungen } from '@/types/enriched';
import type { Kunden, Fahrzeuge, Auftraege, Rechnungen, JahresinspektionPlanen, RechnungsPdfErstellen } from '@/types/app';
import { APP_IDS, LOOKUP_OPTIONS } from '@/types/app';
import { LivingAppsService, extractRecordId, createRecordUrl } from '@/services/livingAppsService';
import { lookupKey, formatDate, formatCurrency } from '@/lib/formatters';
import { useClock, gruss, namen, undoToast } from '@/lib/polish';
import { AI_PHOTO_SCAN, AI_PHOTO_LOCATION } from '@/config/ai-features';
import { DashboardSkeleton, DashboardError } from '@/components/DashboardStates';
import { DashboardGrid } from '@/components/DashboardGrid';
import { HeroBanner } from '@/components/HeroBanner';
import { WorkList } from '@/components/WorkList';
import { StatStrip, StatStripItem } from '@/components/StatCard';
import {
  KanbanWidget,
  type KanbanCard,
  type KanbanColumn,
  type KanbanTone,
} from '@/components/widgets/KanbanWidget';
import {
  ChartWidget,
  type ChartRow,
} from '@/components/widgets/ChartWidget';
import {
  useRecordOverlayStack,
  RecordOverlayHost,
  RecordHeader,
  RecordAttachments,
} from '@/components/widgets/RecordView';
import { AuftraegeDetails } from '@/components/details/AuftraegeDetails';
import { FahrzeugeDetails } from '@/components/details/FahrzeugeDetails';
import { KundenDetails } from '@/components/details/KundenDetails';
import { RechnungenDetails } from '@/components/details/RechnungenDetails';
import { RechnungsPdfErstellenDetails } from '@/components/details/RechnungsPdfErstellenDetails';
import { JahresinspektionPlanenDetails } from '@/components/details/JahresinspektionPlanenDetails';
import { AuftraegeDialog, type AuftraegeDialogDefaults } from '@/components/dialogs/AuftraegeDialog';
import { RechnungenDialog, type RechnungenDialogDefaults } from '@/components/dialogs/RechnungenDialog';
import { RechnungsPdfErstellenDialog, type RechnungsPdfErstellenDialogDefaults } from '@/components/dialogs/RechnungsPdfErstellenDialog';
import { JahresinspektionPlanenDialog, type JahresinspektionPlanenDialogDefaults } from '@/components/dialogs/JahresinspektionPlanenDialog';
import {
  IconAlertTriangle,
  IconFileInvoice,
  IconCar,
  IconPlus,
  IconTool,
  IconFilePower,
} from '@tabler/icons-react';

// Overlay item union
type OverlayItem =
  | { type: 'auftrag'; record: Auftraege }
  | { type: 'rechnung'; record: Rechnungen }
  | { type: 'kunde'; record: Kunden }
  | { type: 'fahrzeug'; record: Fahrzeuge }
  | { type: 'jahresinspektion'; record: JahresinspektionPlanen }
  | { type: 'pdferstellen'; record: RechnungsPdfErstellen };

// Kanban columns from schema
const AUFTRAG_COLUMNS: KanbanColumn[] = (LOOKUP_OPTIONS['auftraege']?.['status'] ?? []).map(o => ({
  key: o.key,
  label: o.label,
}));

function toneForAuftrag(status: string | undefined): KanbanTone {
  if (status === 'abgeschlossen') return 'success';
  if (status === 'in_bearbeitung') return 'primary';
  if (status === 'storniert') return 'default';
  return 'warning'; // offen
}

export default function DashboardOverview() {
  const {
    kunden, fahrzeuge, auftraege, rechnungen, jahresinspektionPlanen, rechnungsPdfErstellen,
    kundenMap, fahrzeugeMap, auftraegeMap, rechnungenMap,
    loading, error, fetchAll,
  } = useDashboardData();

  const clock = useClock();

  const enrichedFahrzeuge = enrichFahrzeuge(fahrzeuge, { kundenMap });
  const enrichedAuftraege = enrichAuftraege(auftraege, { kundenMap, fahrzeugeMap });
  const enrichedRechnungen = enrichRechnungen(rechnungen, { kundenMap, auftraegeMap });
  const enrichedJahresinspektionPlanen = enrichJahresinspektionPlanen(jahresinspektionPlanen, { fahrzeugeMap });
  const enrichedRechnungsPdfErstellen = enrichRechnungsPdfErstellen(rechnungsPdfErstellen, { rechnungenMap });

  // Overlay stack
  const overlay = useRecordOverlayStack<OverlayItem>();

  // Dialog states
  const [auftragDialog, setAuftragDialog] = useState<{ open: boolean; defaults?: AuftraegeDialogDefaults; recordId?: string }>({ open: false });
  const [rechnungDialog, setRechnungDialog] = useState<{ open: boolean; defaults?: RechnungenDialogDefaults; recordId?: string }>({ open: false });
  const [pdfDialog, setPdfDialog] = useState<{ open: boolean; defaults?: RechnungsPdfErstellenDialogDefaults; recordId?: string }>({ open: false });
  const [inspektionDialog, setInspektionDialog] = useState<{ open: boolean; defaults?: JahresinspektionPlanenDialogDefaults; recordId?: string }>({ open: false });

  // Derived data
  const today = format(clock, 'yyyy-MM-dd');

  const ueberfaelligeRechnungen = useMemo(
    () => enrichedRechnungen.filter(r =>
      lookupKey(r.fields.status) === 'ueberfaellig'
    ),
    [enrichedRechnungen],
  );

  const offeneAuftraege = useMemo(
    () => enrichedAuftraege.filter(r => lookupKey(r.fields.status) === 'offen'),
    [enrichedAuftraege],
  );

  const inBearbeitungAuftraege = useMemo(
    () => enrichedAuftraege.filter(r => lookupKey(r.fields.status) === 'in_bearbeitung'),
    [enrichedAuftraege],
  );

  const kanbanCards = useMemo<KanbanCard[]>(
    () => enrichedAuftraege
      .filter(r => lookupKey(r.fields.status) !== 'storniert')
      .sort((a, b) => {
        const da = a.fields.geplanter_termin ?? '';
        const db = b.fields.geplanter_termin ?? '';
        return da.localeCompare(db);
      })
      .map(r => {
        const status = lookupKey(r.fields.status) ?? AUFTRAG_COLUMNS[0]?.key ?? '';
        return {
          id: `auftrag:${r.record_id}`,
          column: status,
          title: r.fields.auftragsnummer ?? 'Auftrag',
          subtitle: [r.kundeName, r.fields.geplanter_termin ? formatDate(r.fields.geplanter_termin) : undefined].filter(Boolean).join(' · ') || undefined,
          tone: toneForAuftrag(status),
        };
      }),
    [enrichedAuftraege],
  );

  // Advance Auftrag status
  const advanceAuftrag = useCallback(async (r: Auftraege) => {
    const cur = lookupKey(r.fields.status);
    const next = cur === 'offen' ? 'in_bearbeitung' : cur === 'in_bearbeitung' ? 'abgeschlossen' : null;
    if (!next) return;
    const prev = r.fields.status;
    // Optimistic
    r.fields.status = { key: next, label: AUFTRAG_COLUMNS.find(c => c.key === next)?.label ?? next };
    try {
      await LivingAppsService.updateAuftraegeEntry(r.record_id, { status: next });
      undoToast(`Auftrag ${r.fields.auftragsnummer} → ${AUFTRAG_COLUMNS.find(c => c.key === next)?.label}`, async () => {
        r.fields.status = prev;
        await LivingAppsService.updateAuftraegeEntry(r.record_id, { status: lookupKey(prev) ?? cur ?? 'offen' });
        fetchAll();
      });
    } catch {
      r.fields.status = prev;
      fetchAll();
    }
  }, [fetchAll]);

  // Kanban card move
  const handleCardMove = useCallback(async (cardId: string, newColumn: string) => {
    const id = cardId.split(':')[1] ?? '';
    const record = auftraege.find(r => r.record_id === id);
    if (!record) return;
    const prevStatus = record.fields.status;
    const newLabel = AUFTRAG_COLUMNS.find(c => c.key === newColumn)?.label ?? newColumn;
    // Optimistic
    record.fields.status = { key: newColumn, label: newLabel };
    try {
      await LivingAppsService.updateAuftraegeEntry(id, { status: newColumn });
      undoToast(`Status: ${newLabel}`, async () => {
        record.fields.status = prevStatus;
        await LivingAppsService.updateAuftraegeEntry(id, { status: lookupKey(prevStatus) ?? 'offen' });
        fetchAll();
      });
    } catch {
      record.fields.status = prevStatus;
      fetchAll();
    }
  }, [auftraege, fetchAll]);

  // Mark Rechnung as bezahlt
  const markRechnungBezahlt = useCallback(async (r: Rechnungen) => {
    const prev = r.fields.status;
    r.fields.status = { key: 'bezahlt', label: 'Bezahlt' };
    try {
      await LivingAppsService.updateRechnungenEntry(r.record_id, { status: 'bezahlt' });
      undoToast(`Rechnung ${r.fields.rechnungsnummer} als bezahlt markiert`, async () => {
        r.fields.status = prev;
        await LivingAppsService.updateRechnungenEntry(r.record_id, { status: lookupKey(prev) ?? 'offen' });
        fetchAll();
      });
    } catch {
      r.fields.status = prev;
      fetchAll();
    }
  }, [fetchAll]);

  // Context line
  const contextLine = useMemo(() => {
    if (ueberfaelligeRechnungen.length > 0) {
      const names = namen(ueberfaelligeRechnungen.map(r => (r as EnrichedRechnungen).kundeName ?? r.fields.rechnungsnummer ?? ''));
      return `${names} ${ueberfaelligeRechnungen.length === 1 ? 'hat eine überfällige Rechnung' : 'haben überfällige Rechnungen'}.`;
    }
    if (offeneAuftraege.length > 0) {
      return `${offeneAuftraege.length} offene ${offeneAuftraege.length === 1 ? 'Auftrag' : 'Aufträge'} warten auf Bearbeitung.`;
    }
    return 'Alle Aufträge und Rechnungen sind auf dem neuesten Stand.';
  }, [ueberfaelligeRechnungen, offeneAuftraege]);

  // Rechnungen chart rows
  const rechnungChartRows = useMemo<ChartRow<Rechnungen>[]>(
    () => rechnungen.map(r => ({ id: `rechnung:${r.record_id}`, data: r })),
    [rechnungen],
  );

  // ─── Every hook goes ABOVE this line ───
  if (loading) return <DashboardSkeleton />;
  if (error) return <DashboardError error={error} onRetry={fetchAll} />;
  // ─── Below this line: plain derivations only ───

  const nextInspektionFahrzeug = fahrzeuge
    .filter(f => f.fields.letzte_inspektion)
    .sort((a, b) => (a.fields.letzte_inspektion ?? '').localeCompare(b.fields.letzte_inspektion ?? ''))
    [0];

  return (
    <>
      {/* Page header */}
      <div className="mb-6 flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            {gruss(clock)} Werkstatt-Manager
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">{contextLine}</p>
        </div>
        <button
          className="flex items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 shrink-0"
          onClick={() => setAuftragDialog({ open: true })}
        >
          <IconPlus size={16} className="shrink-0" />
          Neuer Auftrag
        </button>
      </div>

      <DashboardGrid
        variant="wide"
        hero={
          ueberfaelligeRechnungen.length > 0 ? (
            <HeroBanner
              icon={<IconAlertTriangle size={18} />}
              action={{
                label: 'Als bezahlt markieren',
                onClick: () => markRechnungBezahlt(ueberfaelligeRechnungen[0]),
              }}
            >
              <b>{namen(ueberfaelligeRechnungen.map(r => (r as EnrichedRechnungen).kundeName ?? r.fields.rechnungsnummer ?? ''))}</b>
              {' '}
              {ueberfaelligeRechnungen.length === 1
                ? `— Rechnung ${ueberfaelligeRechnungen[0].fields.rechnungsnummer} ist überfällig`
                : `— ${ueberfaelligeRechnungen.length} Rechnungen sind überfällig`}
              {ueberfaelligeRechnungen[0]?.fields.faelligkeitsdatum
                ? `, fällig seit ${formatDate(ueberfaelligeRechnungen[0].fields.faelligkeitsdatum)}`
                : ''}.
            </HeroBanner>
          ) : undefined
        }
        kpis={
          <StatStrip>
            <StatStripItem
              title="Offen"
              value={offeneAuftraege.length}
              icon={<IconTool size={16} className="shrink-0" />}
              tone={offeneAuftraege.length > 0 ? 'warning' : 'default'}
            />
            <StatStripItem
              title="In Bearbeitung"
              value={inBearbeitungAuftraege.length}
              icon={<IconTool size={16} className="shrink-0" />}
              tone={inBearbeitungAuftraege.length > 0 ? 'primary' : 'default'}
            />
            <StatStripItem
              title="Überfällige Rechnungen"
              value={ueberfaelligeRechnungen.length}
              icon={<IconFileInvoice size={16} className="shrink-0" />}
              tone={ueberfaelligeRechnungen.length > 0 ? 'destructive' : 'default'}
            />
            <StatStripItem
              title="Fahrzeuge"
              value={fahrzeuge.length}
              icon={<IconCar size={16} className="shrink-0" />}
            />
          </StatStrip>
        }
        primary={
          <KanbanWidget
            columns={AUFTRAG_COLUMNS}
            defaultCollapsed={['storniert']}
            cards={kanbanCards}
            onCardClick={card => {
              const id = card.id.split(':')[1] ?? '';
              const record = auftraege.find(r => r.record_id === id);
              if (record) overlay.replace({ type: 'auftrag', record });
            }}
            onCardMove={handleCardMove}
            onAddCard={column => setAuftragDialog({ open: true, defaults: { status: column } })}
          />
        }
        aside={
          <>
            <WorkList
              title="Überfällige & offene Rechnungen"
              items={enrichedRechnungen
                .filter(r => {
                  const st = lookupKey(r.fields.status);
                  return st === 'ueberfaellig' || st === 'offen';
                })
                .sort((a, b) => {
                  const stA = lookupKey(a.fields.status) === 'ueberfaellig' ? 0 : 1;
                  const stB = lookupKey(b.fields.status) === 'ueberfaellig' ? 0 : 1;
                  if (stA !== stB) return stA - stB;
                  return (a.fields.faelligkeitsdatum ?? '').localeCompare(b.fields.faelligkeitsdatum ?? '');
                })
                .slice(0, 8)
                .map(r => {
                  const isUeberfaellig = lookupKey(r.fields.status) === 'ueberfaellig';
                  return {
                    id: r.record_id,
                    title: (r as EnrichedRechnungen).kundeName ?? r.fields.rechnungsnummer ?? '—',
                    secondLine: (
                      <>
                        <span className={`font-medium ${isUeberfaellig ? 'text-destructive' : 'text-warning'}`}>
                          {isUeberfaellig ? 'Überfällig' : 'Offen'}
                        </span>
                        {r.fields.faelligkeitsdatum && (
                          <span className="text-muted-foreground"> · fällig {formatDate(r.fields.faelligkeitsdatum)}</span>
                        )}
                        {r.fields.bruttobetrag != null && (
                          <span className="text-muted-foreground"> · {formatCurrency(r.fields.bruttobetrag)}</span>
                        )}
                      </>
                    ),
                    action: isUeberfaellig
                      ? { label: '✓ Bezahlt', onClick: () => { void markRechnungBezahlt(r); } }
                      : undefined,
                  };
                })}
              onItemClick={id => {
                const record = rechnungen.find(r => r.record_id === id);
                if (record) overlay.replace({ type: 'rechnung', record });
              }}
              empty={{
                text: 'Alle Rechnungen bezahlt',
                action: { label: 'Neue Rechnung', onClick: () => setRechnungDialog({ open: true }) },
              }}
            />

            <ChartWidget
              title="Rechnungen nach Status"
              rows={rechnungChartRows}
              dimension={{
                kind: 'category',
                accessor: r => r.data.fields.status,
              }}
              measure={{
                aggregate: 'sum',
                label: 'Betrag',
                value: r => r.data.fields.bruttobetrag ?? null,
                format: 'currency',
              }}
            />
          </>
        }
      />

      {/* Jahresinspektion quick-action */}
      <div className="mt-6 rounded-lg border bg-card p-4">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="rounded-md bg-primary/10 p-2">
              <IconCar size={20} className="text-primary shrink-0" />
            </div>
            <div>
              <p className="text-sm font-medium">Jahresinspektion planen</p>
              <p className="text-xs text-muted-foreground">
                Fahrzeug auswählen und direkt einen Inspektionsauftrag anlegen
                {nextInspektionFahrzeug
                  ? ` — letzter Termin: ${nextInspektionFahrzeug.fields.kennzeichen} (${formatDate(nextInspektionFahrzeug.fields.letzte_inspektion)})`
                  : ''}
              </p>
            </div>
          </div>
          <button
            className="flex items-center gap-2 rounded-md border px-3 py-1.5 text-sm font-medium hover:bg-accent shrink-0"
            onClick={() => setInspektionDialog({ open: true })}
          >
            <IconPlus size={14} className="shrink-0" />
            Planen
          </button>
        </div>
      </div>

      {/* Rechnungs-PDF Tool */}
      <div className="mt-3 rounded-lg border bg-card p-4">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="rounded-md bg-primary/10 p-2">
              <IconFilePower size={20} className="text-primary shrink-0" />
            </div>
            <div>
              <p className="text-sm font-medium">Rechnungs-PDF erstellen</p>
              <p className="text-xs text-muted-foreground">
                Rechnung als fertiges PDF-Dokument speichern (Rechnungsnummer, Kundenname, Beträge)
              </p>
            </div>
          </div>
          <button
            className="flex items-center gap-2 rounded-md border px-3 py-1.5 text-sm font-medium hover:bg-accent shrink-0"
            onClick={() => setPdfDialog({ open: true })}
          >
            <IconPlus size={14} className="shrink-0" />
            PDF erstellen
          </button>
        </div>
      </div>

      {/* ── Overlay stack ── */}
      <RecordOverlayHost
        overlay={overlay}
        render={top => {
          if (top.type === 'auftrag') {
            const r = top.record;
            const auftragKunde = kunden.find(k => k.record_id === extractRecordId(r.fields.kunde));
            return (
              <>
                <RecordHeader
                  title={r.fields.auftragsnummer ?? 'Auftrag'}
                  subtitle={[auftragKunde ? `${auftragKunde.fields.vorname ?? ''} ${auftragKunde.fields.nachname ?? ''}`.trim() : undefined, r.fields.arbeitsbeschreibung?.slice(0, 60)].filter(Boolean).join(' · ') || undefined}
                />
                <AuftraegeDetails
                  record={r}
                  kundenList={kunden}
                  onOpenKunden={k => overlay.push({ type: 'kunde', record: k })}
                  fahrzeugeList={fahrzeuge}
                  onOpenFahrzeuge={f => overlay.push({ type: 'fahrzeug', record: f })}
                  rechnungenList={rechnungen}
                  onOpenRechnungen={rech => overlay.push({ type: 'rechnung', record: rech })}
                  onAddRechnungen={() => setRechnungDialog({ open: true, defaults: { auftrag: r.record_id, kunde: extractRecordId(r.fields.kunde) ?? undefined } })}
                />
              </>
            );
          }
          if (top.type === 'rechnung') {
            const r = top.record;
            const rKunde = kunden.find(k => k.record_id === extractRecordId(r.fields.kunde));
            return (
              <>
                <RecordHeader
                  title={r.fields.rechnungsnummer ?? 'Rechnung'}
                  subtitle={[rKunde ? `${rKunde.fields.vorname ?? ''} ${rKunde.fields.nachname ?? ''}`.trim() : undefined, r.fields.bruttobetrag != null ? formatCurrency(r.fields.bruttobetrag) : undefined].filter(Boolean).join(' · ') || undefined}
                />
                <RechnungenDetails
                  record={r}
                  kundenList={kunden}
                  onOpenKunden={k => overlay.push({ type: 'kunde', record: k })}
                  auftraegeList={auftraege}
                  onOpenAuftraege={a => overlay.push({ type: 'auftrag', record: a })}
                  rechnungsPdfErstellenList={rechnungsPdfErstellen}
                  onOpenRechnungsPdfErstellen={pdf => overlay.push({ type: 'pdferstellen', record: pdf })}
                  onAddRechnungsPdfErstellen={() => setPdfDialog({ open: true, defaults: { rechnung: r.record_id } })}
                />
              </>
            );
          }
          if (top.type === 'kunde') {
            const r = top.record;
            return (
              <>
                <RecordHeader
                  title={[r.fields.vorname, r.fields.nachname].filter(Boolean).join(' ') || 'Kunde'}
                  subtitle={[r.fields.email, r.fields.telefon].filter(Boolean).join(' · ') || undefined}
                />
                <KundenDetails
                  record={r}
                  fahrzeugeList={fahrzeuge}
                  onOpenFahrzeuge={f => overlay.push({ type: 'fahrzeug', record: f })}
                  onAddFahrzeuge={() => {}}
                  auftraegeList={auftraege}
                  onOpenAuftraege={a => overlay.push({ type: 'auftrag', record: a })}
                  onAddAuftraege={() => setAuftragDialog({ open: true, defaults: { kunde: r.record_id } })}
                  rechnungenList={rechnungen}
                  onOpenRechnungen={rech => overlay.push({ type: 'rechnung', record: rech })}
                  onAddRechnungen={() => setRechnungDialog({ open: true, defaults: { kunde: r.record_id } })}
                />
              </>
            );
          }
          if (top.type === 'fahrzeug') {
            const r = top.record;
            return (
              <>
                <RecordHeader
                  title={r.fields.kennzeichen ?? 'Fahrzeug'}
                  subtitle={[r.fields.marke, r.fields.modell, r.fields.baujahr?.toString()].filter(Boolean).join(' · ') || undefined}
                />
                <FahrzeugeDetails
                  record={r}
                  kundenList={kunden}
                  onOpenKunden={k => overlay.push({ type: 'kunde', record: k })}
                  auftraegeList={auftraege}
                  onOpenAuftraege={a => overlay.push({ type: 'auftrag', record: a })}
                  onAddAuftraege={() => setAuftragDialog({ open: true, defaults: { fahrzeug: r.record_id } })}
                  jahresinspektionPlanenList={jahresinspektionPlanen}
                  onOpenJahresinspektionPlanen={ji => overlay.push({ type: 'jahresinspektion', record: ji })}
                  onAddJahresinspektionPlanen={() => setInspektionDialog({ open: true, defaults: { fahrzeug: r.record_id } })}
                />
              </>
            );
          }
          if (top.type === 'jahresinspektion') {
            const r = top.record;
            const jiF = fahrzeuge.find(f => f.record_id === extractRecordId(r.fields.fahrzeug));
            return (
              <>
                <RecordHeader
                  title={jiF ? `Jahresinspektion — ${jiF.fields.kennzeichen}` : 'Jahresinspektion'}
                  subtitle={r.fields.wunschtermin ? `Wunschtermin: ${formatDate(r.fields.wunschtermin)}` : undefined}
                />
                <JahresinspektionPlanenDetails
                  record={r}
                  fahrzeugeList={fahrzeuge}
                  onOpenFahrzeuge={f => overlay.push({ type: 'fahrzeug', record: f })}
                />
              </>
            );
          }
          if (top.type === 'pdferstellen') {
            const r = top.record;
            const rech = rechnungen.find(re => re.record_id === extractRecordId(r.fields.rechnung));
            return (
              <>
                <RecordHeader
                  title={`PDF — ${rech?.fields.rechnungsnummer ?? 'Rechnung'}`}
                  subtitle={r.fields.erstellt_am ? `Erstellt am ${formatDate(r.fields.erstellt_am)}` : undefined}
                />
                <RechnungsPdfErstellenDetails
                  record={r}
                  rechnungenList={rechnungen}
                  onOpenRechnungen={re => overlay.push({ type: 'rechnung', record: re })}
                />
              </>
            );
          }
          return null;
        }}
        footer={top => {
          if (top.type === 'auftrag') {
            const r = top.record;
            const cur = lookupKey(r.fields.status);
            if (cur === 'offen') return { label: '→ In Bearbeitung', onClick: () => void advanceAuftrag(r) };
            if (cur === 'in_bearbeitung') return { label: '✓ Abschließen', onClick: () => void advanceAuftrag(r) };
          }
          if (top.type === 'rechnung') {
            const r = top.record;
            const st = lookupKey(r.fields.status);
            if (st === 'ueberfaellig' || st === 'offen') return { label: '✓ Als bezahlt markieren', onClick: () => void markRechnungBezahlt(r) };
          }
          return undefined;
        }}
        onEdit={top => {
          if (top.type === 'auftrag') {
            setAuftragDialog({ open: true, recordId: top.record.record_id, defaults: top.record.fields as AuftraegeDialogDefaults });
          }
          if (top.type === 'rechnung') {
            setRechnungDialog({ open: true, recordId: top.record.record_id, defaults: top.record.fields as RechnungenDialogDefaults });
          }
        }}
      />

      {/* ── Dialogs ── */}
      <AuftraegeDialog
        open={auftragDialog.open}
        onClose={() => setAuftragDialog({ open: false })}
        onSubmit={async fields => {
          if (auftragDialog.recordId) {
            await LivingAppsService.updateAuftraegeEntry(auftragDialog.recordId, fields);
          } else {
            await LivingAppsService.createAuftraegeEntry(fields);
          }
          fetchAll();
        }}
        defaultValues={auftragDialog.defaults}
        recordId={auftragDialog.recordId}
        kundenList={kunden}
        fahrzeugeList={fahrzeuge}
        enablePhotoScan={AI_PHOTO_SCAN['Auftraege']}
        enablePhotoLocation={AI_PHOTO_LOCATION['Auftraege']}
      />

      <RechnungenDialog
        open={rechnungDialog.open}
        onClose={() => setRechnungDialog({ open: false })}
        onSubmit={async fields => {
          if (rechnungDialog.recordId) {
            await LivingAppsService.updateRechnungenEntry(rechnungDialog.recordId, fields);
          } else {
            await LivingAppsService.createRechnungenEntry(fields);
          }
          fetchAll();
        }}
        defaultValues={rechnungDialog.defaults}
        recordId={rechnungDialog.recordId}
        kundenList={kunden}
        auftraegeList={auftraege}
        enablePhotoScan={AI_PHOTO_SCAN['Rechnungen']}
        enablePhotoLocation={AI_PHOTO_LOCATION['Rechnungen']}
      />

      <RechnungsPdfErstellenDialog
        open={pdfDialog.open}
        onClose={() => setPdfDialog({ open: false })}
        onSubmit={async fields => {
          if (pdfDialog.recordId) {
            await LivingAppsService.updateRechnungsPdfErstellenEntry(pdfDialog.recordId, fields);
          } else {
            await LivingAppsService.createRechnungsPdfErstellenEntry(fields);
          }
          fetchAll();
        }}
        defaultValues={pdfDialog.defaults}
        recordId={pdfDialog.recordId}
        rechnungenList={rechnungen}
        enablePhotoScan={AI_PHOTO_SCAN['RechnungsPdfErstellen']}
        enablePhotoLocation={AI_PHOTO_LOCATION['RechnungsPdfErstellen']}
      />

      <JahresinspektionPlanenDialog
        open={inspektionDialog.open}
        onClose={() => setInspektionDialog({ open: false })}
        onSubmit={async fields => {
          await LivingAppsService.createJahresinspektionPlanenEntry(fields);
          fetchAll();
        }}
        defaultValues={inspektionDialog.defaults}
        fahrzeugeList={fahrzeuge}
        enablePhotoScan={AI_PHOTO_SCAN['JahresinspektionPlanen']}
        enablePhotoLocation={AI_PHOTO_LOCATION['JahresinspektionPlanen']}
      />
    </>
  );
}
