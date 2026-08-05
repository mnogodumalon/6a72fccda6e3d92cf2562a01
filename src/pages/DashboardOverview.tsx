import { useCallback, useMemo, useState } from 'react';
import { format } from 'date-fns';
import { useDashboardData } from '@/hooks/useDashboardData';
import { enrichFahrzeuge, enrichAuftraege, enrichRechnungen, enrichJahresinspektionPlanen, enrichRechnungsPdfErstellen } from '@/lib/enrich';
import type { EnrichedAuftraege, EnrichedRechnungen } from '@/types/enriched';
import type { Kunden, Fahrzeuge, Auftraege, Rechnungen, JahresinspektionPlanen, RechnungsPdfErstellen } from '@/types/app';
import { APP_IDS, LOOKUP_OPTIONS } from '@/types/app';
import { LivingAppsService, extractRecordId, createRecordUrl } from '@/services/livingAppsService';
import { lookupKey, formatDate, formatCurrency } from '@/lib/formatters';
import { DashboardSkeleton, DashboardError } from '@/components/DashboardStates';
import { DashboardGrid } from '@/components/DashboardGrid';
import { HeroBanner } from '@/components/HeroBanner';
import { WorkList } from '@/components/WorkList';
import { StatStrip, StatStripItem } from '@/components/StatCard';
import { KanbanWidget, type KanbanCard, type KanbanColumn, type KanbanTone } from '@/components/widgets/KanbanWidget';
import {
  RecordOverlayHost,
  RecordHeader,
  useRecordOverlayStack,
} from '@/components/widgets/RecordView';
import { AuftraegeDetails } from '@/components/details/AuftraegeDetails';
import { RechnungenDetails } from '@/components/details/RechnungenDetails';
import { KundenDetails } from '@/components/details/KundenDetails';
import { FahrzeugeDetails } from '@/components/details/FahrzeugeDetails';
import { JahresinspektionPlanenDetails } from '@/components/details/JahresinspektionPlanenDetails';
import { RechnungsPdfErstellenDetails } from '@/components/details/RechnungsPdfErstellenDetails';
import { AuftraegeDialog } from '@/components/dialogs/AuftraegeDialog';
import { RechnungenDialog } from '@/components/dialogs/RechnungenDialog';
import { KundenDialog } from '@/components/dialogs/KundenDialog';
import { FahrzeugeDialog } from '@/components/dialogs/FahrzeugeDialog';
import { JahresinspektionPlanenDialog } from '@/components/dialogs/JahresinspektionPlanenDialog';
import { RechnungsPdfErstellenDialog } from '@/components/dialogs/RechnungsPdfErstellenDialog';
import type { AuftraegeDialogDefaults } from '@/components/dialogs/AuftraegeDialog';
import type { RechnungenDialogDefaults } from '@/components/dialogs/RechnungenDialog';
import type { JahresinspektionPlanenDialogDefaults } from '@/components/dialogs/JahresinspektionPlanenDialog';
import type { RechnungsPdfErstellenDialogDefaults } from '@/components/dialogs/RechnungsPdfErstellenDialog';
import { AI_PHOTO_SCAN } from '@/config/ai-features';
import { useClock, gruss, namen, undoToast } from '@/lib/polish';
import {
  IconAlertTriangle,
  IconPlus,
  IconFileInvoice,
  IconTools,
  IconCalendarEvent,
  IconCar,
} from '@tabler/icons-react';
import { useNavigate } from 'react-router-dom';

type OverlayItem =
  | { type: 'auftrag'; id: string }
  | { type: 'rechnung'; id: string }
  | { type: 'kunde'; id: string }
  | { type: 'fahrzeug'; id: string }
  | { type: 'inspektion'; id: string }
  | { type: 'pdferstellen'; id: string };

// Aufträge Kanban-Spalten aus dem Schema
const AUFTRAG_COLUMNS: KanbanColumn[] = (LOOKUP_OPTIONS['auftraege']?.['status'] ?? []).map(o => ({
  key: o.key,
  label: o.label,
}));

function toneForAuftragStatus(status: string | undefined): KanbanTone {
  if (status === 'abgeschlossen') return 'success';
  if (status === 'in_bearbeitung') return 'primary';
  if (status === 'storniert') return 'default';
  return 'warning'; // offen
}

export default function DashboardOverview() {
  const clock = useClock();
  const navigate = useNavigate();

  const {
    kunden, fahrzeuge, auftraege, rechnungen, jahresinspektionPlanen, rechnungsPdfErstellen,
    kundenMap, fahrzeugeMap, auftraegeMap, rechnungenMap,
    loading, error, fetchAll,
  } = useDashboardData();

  const enrichedFahrzeuge = enrichFahrzeuge(fahrzeuge, { kundenMap });
  const enrichedAuftraege = enrichAuftraege(auftraege, { kundenMap, fahrzeugeMap });
  const enrichedRechnungen = enrichRechnungen(rechnungen, { kundenMap, auftraegeMap });
  const enrichedJahresinspektionPlanen = enrichJahresinspektionPlanen(jahresinspektionPlanen, { fahrzeugeMap });
  const enrichedRechnungsPdfErstellen = enrichRechnungsPdfErstellen(rechnungsPdfErstellen, { rechnungenMap });

  // Overlay stack
  const overlay = useRecordOverlayStack<OverlayItem>();

  // Dialog state
  const [auftragDialogOpen, setAuftragDialogOpen] = useState(false);
  const [auftragDefaults, setAuftragDefaults] = useState<AuftraegeDialogDefaults | undefined>();
  const [editAuftragId, setEditAuftragId] = useState<string | undefined>();

  const [rechnungDialogOpen, setRechnungDialogOpen] = useState(false);
  const [rechnungDefaults, setRechnungDefaults] = useState<RechnungenDialogDefaults | undefined>();
  const [editRechnungId, setEditRechnungId] = useState<string | undefined>();

  const [kundeDialogOpen, setKundeDialogOpen] = useState(false);
  const [fahrzeugDialogOpen, setFahrzeugDialogOpen] = useState(false);
  const [inspektionDialogOpen, setInspektionDialogOpen] = useState(false);
  const [inspektionDefaults, setInspektionDefaults] = useState<JahresinspektionPlanenDialogDefaults | undefined>();
  const [editInspektionId, setEditInspektionId] = useState<string | undefined>();

  const [pdfDialogOpen, setPdfDialogOpen] = useState(false);
  const [pdfDefaults, setPdfDefaults] = useState<RechnungsPdfErstellenDialogDefaults | undefined>();
  const [editPdfId, setEditPdfId] = useState<string | undefined>();

  // KPI filter
  const [filter, setFilter] = useState<'all' | 'offen' | 'ueberfaellig'>('all');

  // Derived data
  const today = format(clock, 'yyyy-MM-dd');

  const offeneAuftraege = useMemo(
    () => enrichedAuftraege.filter(a => lookupKey(a.fields.status) === 'offen'),
    [enrichedAuftraege],
  );

  const inBearbeitungAuftraege = useMemo(
    () => enrichedAuftraege.filter(a => lookupKey(a.fields.status) === 'in_bearbeitung'),
    [enrichedAuftraege],
  );

  const ueberfaelligeRechnungen = useMemo(
    () => enrichedRechnungen.filter(r => {
      const key = lookupKey(r.fields.status);
      const faellig = r.fields.faelligkeitsdatum;
      return key === 'ueberfaellig' || (key === 'offen' && faellig && faellig < today);
    }),
    [enrichedRechnungen, today],
  );

  const offeneRechnungen = useMemo(
    () => enrichedRechnungen.filter(r => lookupKey(r.fields.status) === 'offen'),
    [enrichedRechnungen],
  );

  // Kanban cards
  const kanbanCards = useMemo<KanbanCard[]>(
    () =>
      enrichedAuftraege.map(a => {
        const status = lookupKey(a.fields.status) ?? 'offen';
        const kundenName = a.kundeName ?? a.fields.auftragsnummer ?? 'Auftrag';
        return {
          id: `auftrag:${a.record_id}`,
          column: status,
          title: kundenName,
          subtitle: a.fields.geplanter_termin ? formatDate(a.fields.geplanter_termin) : undefined,
          tone: toneForAuftragStatus(status),
        };
      }),
    [enrichedAuftraege],
  );

  // Advance helper (shared: hero, worklist, overlay)
  const advanceAuftragStatus = useCallback(
    async (auftrag: EnrichedAuftraege) => {
      const currentKey = lookupKey(auftrag.fields.status) ?? 'offen';
      const next =
        currentKey === 'offen'
          ? 'in_bearbeitung'
          : currentKey === 'in_bearbeitung'
          ? 'abgeschlossen'
          : null;
      if (!next) return;
      const nextLabel = AUFTRAG_COLUMNS.find(c => c.key === next)?.label ?? next;
      const snapshot = { ...auftrag.fields };
      // optimistic
      const updated = enrichedAuftraege.map(a =>
        a.record_id === auftrag.record_id
          ? { ...a, fields: { ...a.fields, status: { key: next, label: nextLabel } } }
          : a,
      );
      void updated; // consumed by fetchAll below
      try {
        await LivingAppsService.updateAuftraegeEntry(auftrag.record_id, { status: next });
        fetchAll();
        undoToast(`Auftrag auf „${nextLabel}" gesetzt`, async () => {
          await LivingAppsService.updateAuftraegeEntry(auftrag.record_id, { status: snapshot.status?.key ?? currentKey });
          fetchAll();
        });
      } catch {
        fetchAll();
      }
    },
    [enrichedAuftraege, fetchAll],
  );

  const markRechnungBezahlt = useCallback(
    async (rechnung: EnrichedRechnungen) => {
      const snapshot = rechnung.fields.status?.key ?? 'offen';
      try {
        await LivingAppsService.updateRechnungenEntry(rechnung.record_id, { status: 'bezahlt' });
        fetchAll();
        undoToast(`Rechnung ${rechnung.fields.rechnungsnummer ?? ''} als bezahlt markiert`, async () => {
          await LivingAppsService.updateRechnungenEntry(rechnung.record_id, { status: snapshot });
          fetchAll();
        });
      } catch {
        fetchAll();
      }
    },
    [fetchAll],
  );

  // Kanban card move
  const moveCard = useCallback(
    async (cardId: string, newColumn: string) => {
      const rid = cardId.split(':')[1];
      if (!rid) return;
      const newLabel = AUFTRAG_COLUMNS.find(c => c.key === newColumn)?.label ?? newColumn;
      try {
        await LivingAppsService.updateAuftraegeEntry(rid, { status: newColumn });
        fetchAll();
        undoToast(`Status auf „${newLabel}" gesetzt`, async () => {
          const prev = auftraege.find(a => a.record_id === rid);
          if (prev) {
            await LivingAppsService.updateAuftraegeEntry(rid, { status: prev.fields.status?.key ?? 'offen' });
            fetchAll();
          }
        });
      } catch {
        fetchAll();
      }
    },
    [auftraege, fetchAll],
  );

  // ─── Every hook goes ABOVE this line ───────────────────────────────────────
  if (loading) return <DashboardSkeleton />;
  if (error) return <DashboardError error={error} onRetry={fetchAll} />;
  // ─── Below this line: plain derivations only ────────────────────────────────

  // Worklist items — offene + in Bearbeitung Aufträge
  const workAuftraege = [...offeneAuftraege, ...inBearbeitungAuftraege]
    .sort((a, b) => (a.fields.geplanter_termin ?? '').localeCompare(b.fields.geplanter_termin ?? ''))
    .slice(0, 8);

  // Worklist rechnungen — überfällig + offen
  const workRechnungen = [
    ...ueberfaelligeRechnungen,
    ...offeneRechnungen.filter(r => !ueberfaelligeRechnungen.find(u => u.record_id === r.record_id)),
  ].slice(0, 6);

  // Context line
  const naechsterAuftrag = enrichedAuftraege
    .filter(a => a.fields.geplanter_termin && a.fields.geplanter_termin >= today)
    .sort((a, b) => (a.fields.geplanter_termin ?? '').localeCompare(b.fields.geplanter_termin ?? ''))[0];

  const contextLine = ueberfaelligeRechnungen.length > 0
    ? `${ueberfaelligeRechnungen.length} Rechnung${ueberfaelligeRechnungen.length > 1 ? 'en' : ''} überfällig — ${namen(ueberfaelligeRechnungen.map(r => r.kundeName ?? r.fields.rechnungsnummer ?? ''))}.`
    : offeneAuftraege.length > 0
    ? `${offeneAuftraege.length} offene Aufträge. ${naechsterAuftrag ? `Nächster Termin: ${namen([naechsterAuftrag.kundeName ?? ''])}.` : 'Alles im Zeitplan.'}`
    : 'Alles up to date — keine offenen Aufträge.';

  // Overlay find helpers
  const findAuftrag = (id: string) => auftraege.find(a => a.record_id === id);
  const findRechnung = (id: string) => rechnungen.find(r => r.record_id === id);
  const findKunde = (id: string) => kunden.find(k => k.record_id === id);
  const findFahrzeug = (id: string) => fahrzeuge.find(f => f.record_id === id);
  const findInspektion = (id: string) => jahresinspektionPlanen.find(i => i.record_id === id);
  const findPdf = (id: string) => rechnungsPdfErstellen.find(p => p.record_id === id);

  // Overlay footer (advance action)
  const overlayFooter = (top: OverlayItem) => {
    if (top.type === 'auftrag') {
      const a = enrichedAuftraege.find(x => x.record_id === top.id);
      const status = lookupKey(a?.fields.status);
      if (!a || status === 'abgeschlossen' || status === 'storniert') return undefined;
      const nextLabel = status === 'offen' ? 'In Bearbeitung' : 'Abschließen';
      return { label: `✓ ${nextLabel}`, onClick: () => advanceAuftragStatus(a) };
    }
    if (top.type === 'rechnung') {
      const r = enrichedRechnungen.find(x => x.record_id === top.id);
      const status = lookupKey(r?.fields.status);
      if (!r || status === 'bezahlt' || status === 'storniert') return undefined;
      return { label: '✓ Als bezahlt markieren', onClick: () => markRechnungBezahlt(r) };
    }
    return undefined;
  };

  return (
    <>
      {/* Page header */}
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-foreground">{gruss(clock)}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{contextLine}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => navigate('/jahresinspektion-planen')}
            className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
          >
            <IconCalendarEvent size={16} className="shrink-0" />
            Jahresinspektion planen
          </button>
          <button
            onClick={() => { setAuftragDefaults(undefined); setEditAuftragId(undefined); setAuftragDialogOpen(true); }}
            className="inline-flex items-center gap-1.5 rounded-md border border-input bg-background px-3 py-2 text-sm font-medium hover:bg-accent"
          >
            <IconPlus size={16} className="shrink-0" />
            Neuer Auftrag
          </button>
        </div>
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
              <b>{namen(ueberfaelligeRechnungen.map(r => r.kundeName ?? r.fields.rechnungsnummer ?? ''))}</b>
              {ueberfaelligeRechnungen.length === 1
                ? ` — Rechnung ${ueberfaelligeRechnungen[0].fields.rechnungsnummer ?? ''} ist überfällig (fällig: ${formatDate(ueberfaelligeRechnungen[0].fields.faelligkeitsdatum)}).`
                : ` — ${ueberfaelligeRechnungen.length} Rechnungen überfällig.`}
            </HeroBanner>
          ) : undefined
        }
        kpis={
          <StatStrip>
            <StatStripItem
              title="Offene Aufträge"
              value={offeneAuftraege.length}
              icon={<IconTools size={16} />}
              tone={offeneAuftraege.length > 5 ? 'warning' : 'default'}
              onClick={() => setFilter(f => f === 'offen' ? 'all' : 'offen')}
              active={filter === 'offen'}
            />
            <StatStripItem
              title="In Bearbeitung"
              value={inBearbeitungAuftraege.length}
              icon={<IconCar size={16} />}
              tone="primary"
            />
            <StatStripItem
              title="Offene Rechnungen"
              value={offeneRechnungen.length}
              icon={<IconFileInvoice size={16} />}
              tone={offeneRechnungen.length > 0 ? 'warning' : 'default'}
              onClick={() => setFilter(f => f === 'ueberfaellig' ? 'all' : 'ueberfaellig')}
              active={filter === 'ueberfaellig'}
            />
            <StatStripItem
              title="Überfällig"
              value={ueberfaelligeRechnungen.length}
              icon={<IconAlertTriangle size={16} />}
              tone={ueberfaelligeRechnungen.length > 0 ? 'destructive' : 'default'}
            />
          </StatStrip>
        }
        primary={
          <KanbanWidget
            columns={AUFTRAG_COLUMNS}
            cards={filter === 'offen'
              ? kanbanCards.filter(c => c.column === 'offen')
              : kanbanCards}
            defaultCollapsed={['storniert']}
            onCardClick={card => overlay.replace({ type: 'auftrag', id: card.id.split(':')[1] ?? '' })}
            onCardMove={moveCard}
            onAddCard={column => {
              setAuftragDefaults({ status: column });
              setEditAuftragId(undefined);
              setAuftragDialogOpen(true);
            }}
          />
        }
        aside={
          <>
            <WorkList
              title="Offene & laufende Aufträge"
              items={workAuftraege.map(a => {
                const status = lookupKey(a.fields.status) ?? 'offen';
                const statusLabel = a.fields.status?.label ?? 'Offen';
                return {
                  id: a.record_id,
                  title: a.kundeName ?? a.fields.auftragsnummer ?? 'Auftrag',
                  secondLine: (
                    <>
                      <span className={status === 'in_bearbeitung' ? 'font-medium text-primary' : 'font-medium text-warning'}>
                        {statusLabel}
                      </span>
                      {a.fields.geplanter_termin && (
                        <span className="text-muted-foreground"> · {formatDate(a.fields.geplanter_termin)}</span>
                      )}
                      {a.fields.geplanter_termin && !false && a.fields.arbeitsbeschreibung && (
                        <span className="text-muted-foreground truncate max-w-[120px]"> · {a.fields.arbeitsbeschreibung.slice(0, 30)}</span>
                      )}
                    </>
                  ),
                  action:
                    status !== 'abgeschlossen' && status !== 'storniert'
                      ? {
                          label: status === 'offen' ? '▶ Starten' : '✓ Fertig',
                          onClick: () => void advanceAuftragStatus(a),
                        }
                      : undefined,
                };
              })}
              onItemClick={id => overlay.replace({ type: 'auftrag', id })}
              empty={{
                text: naechsterAuftrag
                  ? `Nächster Termin: ${namen([naechsterAuftrag.kundeName ?? ''])} — ${formatDate(naechsterAuftrag.fields.geplanter_termin)}`
                  : 'Keine offenen Aufträge — gut gemacht!',
                action: { label: 'Neuer Auftrag', onClick: () => { setAuftragDefaults(undefined); setAuftragDialogOpen(true); } },
              }}
            />
            <WorkList
              title="Rechnungen — offen & überfällig"
              items={workRechnungen.map(r => {
                const status = lookupKey(r.fields.status) ?? 'offen';
                const isUeberfaellig = status === 'ueberfaellig' || (status === 'offen' && !!r.fields.faelligkeitsdatum && r.fields.faelligkeitsdatum < today);
                return {
                  id: r.record_id,
                  title: r.fields.rechnungsnummer ?? 'Rechnung',
                  secondLine: (
                    <>
                      <span className={isUeberfaellig ? 'font-medium text-destructive' : 'font-medium text-warning'}>
                        {isUeberfaellig ? 'Überfällig' : 'Offen'}
                      </span>
                      {r.kundeName && (
                        <span className="text-muted-foreground"> · {r.kundeName}</span>
                      )}
                      {r.fields.bruttobetrag != null && (
                        <span className="text-muted-foreground"> · {formatCurrency(r.fields.bruttobetrag)}</span>
                      )}
                    </>
                  ),
                  action: {
                    label: '✓ Bezahlt',
                    onClick: () => void markRechnungBezahlt(r),
                  },
                };
              })}
              onItemClick={id => overlay.replace({ type: 'rechnung', id })}
              empty={{
                text: 'Alle Rechnungen bezahlt — top!',
                action: { label: 'Neue Rechnung', onClick: () => { setRechnungDefaults(undefined); setRechnungDialogOpen(true); } },
              }}
            />
          </>
        }
      />

      {/* Overlay host — one shell for all entity types */}
      <RecordOverlayHost
        overlay={overlay}
        footer={overlayFooter}
        onEdit={top => {
          if (top.type === 'auftrag') {
            const a = findAuftrag(top.id);
            if (a) { setAuftragDefaults(a.fields as AuftraegeDialogDefaults); setEditAuftragId(a.record_id); setAuftragDialogOpen(true); }
          } else if (top.type === 'rechnung') {
            const r = findRechnung(top.id);
            if (r) { setRechnungDefaults(r.fields as RechnungenDialogDefaults); setEditRechnungId(r.record_id); setRechnungDialogOpen(true); }
          } else if (top.type === 'inspektion') {
            const i = findInspektion(top.id);
            if (i) { setInspektionDefaults(i.fields as JahresinspektionPlanenDialogDefaults); setEditInspektionId(i.record_id); setInspektionDialogOpen(true); }
          } else if (top.type === 'pdferstellen') {
            const p = findPdf(top.id);
            if (p) { setPdfDefaults(p.fields as RechnungsPdfErstellenDialogDefaults); setEditPdfId(p.record_id); setPdfDialogOpen(true); }
          }
        }}
        render={top => {
          if (top.type === 'auftrag') {
            const rec = findAuftrag(top.id);
            if (!rec) return null;
            return (
              <>
                <RecordHeader
                  title={rec.fields.auftragsnummer ?? 'Auftrag'}
                  subtitle={rec.fields.status?.label}
                />
                <AuftraegeDetails
                  record={rec}
                  kundenList={kunden}
                  onOpenKunden={k => overlay.push({ type: 'kunde', id: k.record_id })}
                  fahrzeugeList={fahrzeuge}
                  onOpenFahrzeuge={f => overlay.push({ type: 'fahrzeug', id: f.record_id })}
                  rechnungenList={rechnungen}
                  onOpenRechnungen={r => overlay.push({ type: 'rechnung', id: r.record_id })}
                  onAddRechnungen={() => {
                    setRechnungDefaults({ auftrag: rec.record_id, kunde: extractRecordId(rec.fields.kunde) ?? undefined });
                    setEditRechnungId(undefined);
                    setRechnungDialogOpen(true);
                  }}
                />
              </>
            );
          }
          if (top.type === 'rechnung') {
            const rec = findRechnung(top.id);
            if (!rec) return null;
            return (
              <>
                <RecordHeader
                  title={rec.fields.rechnungsnummer ?? 'Rechnung'}
                  subtitle={rec.fields.status?.label}
                />
                <RechnungenDetails
                  record={rec}
                  kundenList={kunden}
                  onOpenKunden={k => overlay.push({ type: 'kunde', id: k.record_id })}
                  auftraegeList={auftraege}
                  onOpenAuftraege={a => overlay.push({ type: 'auftrag', id: a.record_id })}
                  rechnungsPdfErstellenList={rechnungsPdfErstellen}
                  onOpenRechnungsPdfErstellen={p => overlay.push({ type: 'pdferstellen', id: p.record_id })}
                  onAddRechnungsPdfErstellen={() => {
                    setPdfDefaults({ rechnung: rec.record_id });
                    setEditPdfId(undefined);
                    setPdfDialogOpen(true);
                  }}
                />
              </>
            );
          }
          if (top.type === 'kunde') {
            const rec = findKunde(top.id);
            if (!rec) return null;
            return (
              <>
                <RecordHeader
                  title={`${rec.fields.vorname ?? ''} ${rec.fields.nachname ?? ''}`.trim()}
                  subtitle={rec.fields.email}
                />
                <KundenDetails
                  record={rec}
                  fahrzeugeList={fahrzeuge}
                  onOpenFahrzeuge={f => overlay.push({ type: 'fahrzeug', id: f.record_id })}
                  onAddFahrzeuge={() => { setFahrzeugDialogOpen(true); }}
                  auftraegeList={auftraege}
                  onOpenAuftraege={a => overlay.push({ type: 'auftrag', id: a.record_id })}
                  onAddAuftraege={() => {
                    setAuftragDefaults({ kunde: rec.record_id });
                    setEditAuftragId(undefined);
                    setAuftragDialogOpen(true);
                  }}
                  rechnungenList={rechnungen}
                  onOpenRechnungen={r => overlay.push({ type: 'rechnung', id: r.record_id })}
                  onAddRechnungen={() => {
                    setRechnungDefaults({ kunde: rec.record_id });
                    setEditRechnungId(undefined);
                    setRechnungDialogOpen(true);
                  }}
                />
              </>
            );
          }
          if (top.type === 'fahrzeug') {
            const rec = findFahrzeug(top.id);
            if (!rec) return null;
            return (
              <>
                <RecordHeader
                  title={rec.fields.kennzeichen ?? 'Fahrzeug'}
                  subtitle={[rec.fields.marke, rec.fields.modell, rec.fields.baujahr?.toString()].filter(Boolean).join(' · ')}
                />
                <FahrzeugeDetails
                  record={rec}
                  kundenList={kunden}
                  onOpenKunden={k => overlay.push({ type: 'kunde', id: k.record_id })}
                  auftraegeList={auftraege}
                  onOpenAuftraege={a => overlay.push({ type: 'auftrag', id: a.record_id })}
                  onAddAuftraege={() => {
                    setAuftragDefaults({ fahrzeug: rec.record_id });
                    setEditAuftragId(undefined);
                    setAuftragDialogOpen(true);
                  }}
                  jahresinspektionPlanenList={jahresinspektionPlanen}
                  onOpenJahresinspektionPlanen={i => overlay.push({ type: 'inspektion', id: i.record_id })}
                  onAddJahresinspektionPlanen={() => {
                    setInspektionDefaults({ fahrzeug: rec.record_id });
                    setEditInspektionId(undefined);
                    setInspektionDialogOpen(true);
                  }}
                />
              </>
            );
          }
          if (top.type === 'inspektion') {
            const rec = findInspektion(top.id);
            if (!rec) return null;
            return (
              <>
                <RecordHeader
                  title="Jahresinspektion"
                  subtitle={formatDate(rec.fields.wunschtermin)}
                />
                <JahresinspektionPlanenDetails
                  record={rec}
                  fahrzeugeList={fahrzeuge}
                  onOpenFahrzeuge={f => overlay.push({ type: 'fahrzeug', id: f.record_id })}
                />
              </>
            );
          }
          if (top.type === 'pdferstellen') {
            const rec = findPdf(top.id);
            if (!rec) return null;
            return (
              <>
                <RecordHeader
                  title="Rechnungs-PDF"
                  subtitle={rec.fields.erstellt_am ? formatDate(rec.fields.erstellt_am) : undefined}
                />
                <RechnungsPdfErstellenDetails
                  record={rec}
                  rechnungenList={rechnungen}
                  onOpenRechnungen={r => overlay.push({ type: 'rechnung', id: r.record_id })}
                />
              </>
            );
          }
          return null;
        }}
      />

      {/* Dialogs */}
      <AuftraegeDialog
        open={auftragDialogOpen}
        onClose={() => { setAuftragDialogOpen(false); setEditAuftragId(undefined); setAuftragDefaults(undefined); }}
        onSubmit={async fields => {
          if (editAuftragId) {
            await LivingAppsService.updateAuftraegeEntry(editAuftragId, fields);
          } else {
            await LivingAppsService.createAuftraegeEntry(fields);
          }
          fetchAll();
        }}
        defaultValues={auftragDefaults}
        recordId={editAuftragId}
        kundenList={kunden}
        fahrzeugeList={fahrzeuge}
        enablePhotoScan={AI_PHOTO_SCAN['Auftraege']}
      />

      <RechnungenDialog
        open={rechnungDialogOpen}
        onClose={() => { setRechnungDialogOpen(false); setEditRechnungId(undefined); setRechnungDefaults(undefined); }}
        onSubmit={async fields => {
          if (editRechnungId) {
            await LivingAppsService.updateRechnungenEntry(editRechnungId, fields);
          } else {
            await LivingAppsService.createRechnungenEntry(fields);
          }
          fetchAll();
        }}
        defaultValues={rechnungDefaults}
        recordId={editRechnungId}
        kundenList={kunden}
        auftraegeList={auftraege}
        enablePhotoScan={AI_PHOTO_SCAN['Rechnungen']}
      />

      <KundenDialog
        open={kundeDialogOpen}
        onClose={() => setKundeDialogOpen(false)}
        onSubmit={async fields => {
          await LivingAppsService.createKundenEntry(fields);
          fetchAll();
        }}
        enablePhotoScan={AI_PHOTO_SCAN['Kunden']}
      />

      <FahrzeugeDialog
        open={fahrzeugDialogOpen}
        onClose={() => setFahrzeugDialogOpen(false)}
        onSubmit={async fields => {
          await LivingAppsService.createFahrzeugeEntry(fields);
          fetchAll();
        }}
        kundenList={kunden}
        enablePhotoScan={AI_PHOTO_SCAN['Fahrzeuge']}
      />

      <JahresinspektionPlanenDialog
        open={inspektionDialogOpen}
        onClose={() => { setInspektionDialogOpen(false); setEditInspektionId(undefined); setInspektionDefaults(undefined); }}
        onSubmit={async fields => {
          if (editInspektionId) {
            await LivingAppsService.updateJahresinspektionPlanenEntry(editInspektionId, fields);
          } else {
            // Jahresinspektion planen: Wunschtermin + Auftrag mit Jahresinspektion anlegen
            const insp = await LivingAppsService.createJahresinspektionPlanenEntry(fields);
            // Auftrag automatisch erstellen
            if (fields.fahrzeug || insp.record_id) {
              await LivingAppsService.createAuftraegeEntry({
                arbeitsbeschreibung: 'Jahresinspektion nach Herstellervorgabe',
                geplanter_termin: fields.wunschtermin,
                fahrzeug: fields.fahrzeug,
                status: 'offen',
              }).catch(() => { /* Auftrag optional — Inspektion ist gespeichert */ });
            }
          }
          fetchAll();
        }}
        defaultValues={inspektionDefaults}
        recordId={editInspektionId}
        fahrzeugeList={fahrzeuge}
        enablePhotoScan={AI_PHOTO_SCAN['JahresinspektionPlanen']}
      />

      <RechnungsPdfErstellenDialog
        open={pdfDialogOpen}
        onClose={() => { setPdfDialogOpen(false); setEditPdfId(undefined); setPdfDefaults(undefined); }}
        onSubmit={async fields => {
          if (editPdfId) {
            await LivingAppsService.updateRechnungsPdfErstellenEntry(editPdfId, fields);
          } else {
            await LivingAppsService.createRechnungsPdfErstellenEntry(fields);
          }
          fetchAll();
        }}
        defaultValues={pdfDefaults}
        recordId={editPdfId}
        rechnungenList={rechnungen}
        enablePhotoScan={AI_PHOTO_SCAN['RechnungsPdfErstellen']}
      />
    </>
  );
}
