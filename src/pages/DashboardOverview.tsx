import { useState, useMemo, useCallback } from 'react';
import { format, isPast, isToday } from 'date-fns';
import { useDashboardData } from '@/hooks/useDashboardData';
import { enrichFahrzeuge, enrichAuftraege, enrichRechnungen, enrichJahresinspektionPlanen, enrichRechnungsPdfErstellen } from '@/lib/enrich';
import type { EnrichedAuftraege, EnrichedRechnungen } from '@/types/enriched';
import type { Kunden, Fahrzeuge, Auftraege, Rechnungen, JahresinspektionPlanen, RechnungsPdfErstellen } from '@/types/app';
import { APP_IDS, LOOKUP_OPTIONS } from '@/types/app';
import { LivingAppsService, extractRecordId, createRecordUrl } from '@/services/livingAppsService';
import { lookupKey, formatDate, formatCurrency } from '@/lib/formatters';
import { useClock, gruss, namen, undoToast } from '@/lib/polish';
import { DashboardSkeleton, DashboardError } from '@/components/DashboardStates';
import { DashboardGrid } from '@/components/DashboardGrid';
import { WorkList } from '@/components/WorkList';
import { HeroBanner } from '@/components/HeroBanner';
import { StatStrip, StatStripItem } from '@/components/StatCard';
import {
  KanbanWidget,
  type KanbanCard,
  type KanbanColumn,
  type KanbanTone,
} from '@/components/widgets/KanbanWidget';
import {
  useRecordOverlayStack,
  RecordOverlayHost,
  RecordHeader,
  RecordAttachments,
} from '@/components/widgets/RecordView';
import { AuftraegeDetails } from '@/components/details/AuftraegeDetails';
import { KundenDetails } from '@/components/details/KundenDetails';
import { FahrzeugeDetails } from '@/components/details/FahrzeugeDetails';
import { RechnungenDetails } from '@/components/details/RechnungenDetails';
import { RechnungsPdfErstellenDetails } from '@/components/details/RechnungsPdfErstellenDetails';
import { JahresinspektionPlanenDetails } from '@/components/details/JahresinspektionPlanenDetails';
import { AuftraegeDialog } from '@/components/dialogs/AuftraegeDialog';
import { RechnungenDialog } from '@/components/dialogs/RechnungenDialog';
import { AI_PHOTO_SCAN } from '@/config/ai-features';
import {
  IconAlertTriangle,
  IconPlus,
  IconClipboardList,
  IconReceipt,
  IconCar,
  IconUsers,
  IconCheck,
} from '@tabler/icons-react';

// ─── Overlay union ──────────────────────────────────────────────────────────
type OverlayItem =
  | { type: 'auftrag'; id: string }
  | { type: 'kunde'; id: string }
  | { type: 'fahrzeug'; id: string }
  | { type: 'rechnung'; id: string }
  | { type: 'rechnungsPdf'; id: string }
  | { type: 'inspektion'; id: string };

// ─── Kanban columns ─────────────────────────────────────────────────────────
const AUFTRAG_COLUMNS: KanbanColumn[] = (LOOKUP_OPTIONS['auftraege']?.['status'] ?? []).map(o => ({
  key: o.key,
  label: o.label,
}));

function toneForAuftragStatus(key: string | undefined): KanbanTone {
  if (key === 'abgeschlossen') return 'success';
  if (key === 'in_bearbeitung') return 'primary';
  if (key === 'storniert') return 'default';
  return 'warning'; // offen
}

export default function DashboardOverview() {
  const {
    kunden, fahrzeuge, auftraege, rechnungen, jahresinspektionPlanen, rechnungsPdfErstellen,
    kundenMap, fahrzeugeMap, auftraegeMap, rechnungenMap,
    loading, error, fetchAll,
  } = useDashboardData();

  // ─── All hooks ABOVE early returns ──────────────────────────────────────
  const clock = useClock();

  const enrichedFahrzeuge = enrichFahrzeuge(fahrzeuge, { kundenMap });
  const enrichedAuftraege = enrichAuftraege(auftraege, { kundenMap, fahrzeugeMap });
  const enrichedRechnungen = enrichRechnungen(rechnungen, { kundenMap, auftraegeMap });
  const enrichedJahresinspektionPlanen = enrichJahresinspektionPlanen(jahresinspektionPlanen, { fahrzeugeMap });
  const enrichedRechnungsPdfErstellen = enrichRechnungsPdfErstellen(rechnungsPdfErstellen, { rechnungenMap });

  const overlay = useRecordOverlayStack<OverlayItem>();

  // Dialog state
  const [auftragDialogOpen, setAuftragDialogOpen] = useState(false);
  const [auftragDefaults, setAuftragDefaults] = useState<Record<string, unknown> | undefined>(undefined);
  const [auftragEditId, setAuftragEditId] = useState<string | undefined>(undefined);

  const [rechnungDialogOpen, setRechnungDialogOpen] = useState(false);
  const [rechnungDefaults, setRechnungDefaults] = useState<Record<string, unknown> | undefined>(undefined);
  const [rechnungEditId, setRechnungEditId] = useState<string | undefined>(undefined);

  // Filter state
  const [statusFilter, setStatusFilter] = useState<string | null>(null);

  // Kanban cards
  const cards = useMemo<KanbanCard[]>(
    () =>
      enrichedAuftraege.map(a => {
        const key = lookupKey(a.fields.status) ?? 'offen';
        const kundeName = a.kundeName ?? a.fields.auftragsnummer ?? 'Auftrag';
        const fahrzeugLabel = a.fahrzeugName ?? '';
        return {
          id: `auftrag:${a.record_id}`,
          column: key,
          title: kundeName,
          subtitle: fahrzeugLabel
            ? `${fahrzeugLabel}${a.fields.geplanter_termin ? ' · ' + formatDate(a.fields.geplanter_termin) : ''}`
            : a.fields.geplanter_termin
            ? formatDate(a.fields.geplanter_termin)
            : undefined,
          tone: toneForAuftragStatus(key),
        };
      }),
    [enrichedAuftraege],
  );

  // Überfällige Rechnungen
  const ueberfaelligeRechnungen = useMemo<EnrichedRechnungen[]>(
    () =>
      enrichedRechnungen.filter(r => {
        const key = lookupKey(r.fields.status);
        if (key === 'bezahlt' || key === 'storniert') return false;
        if (key === 'ueberfaellig') return true;
        if (r.fields.faelligkeitsdatum && isPast(new Date(r.fields.faelligkeitsdatum)) && !isToday(new Date(r.fields.faelligkeitsdatum))) return true;
        return false;
      }),
    [enrichedRechnungen],
  );

  // Offene Aufträge
  const offeneAuftraege = useMemo(
    () => auftraege.filter(a => lookupKey(a.fields.status) === 'offen'),
    [auftraege],
  );

  // Heute geplante Aufträge
  const heuteAuftraege = useMemo(() => {
    const today = format(clock, 'yyyy-MM-dd');
    return enrichedAuftraege.filter(a => a.fields.geplanter_termin?.startsWith(today));
  }, [enrichedAuftraege, clock]);

  // Advance Auftrag status helper
  const advanceAuftrag = useCallback(async (a: Auftraege | EnrichedAuftraege) => {
    const cur = lookupKey(a.fields.status) ?? 'offen';
    const NEXT: Record<string, string> = {
      offen: 'in_bearbeitung',
      in_bearbeitung: 'abgeschlossen',
    };
    const next = NEXT[cur];
    if (!next) return;
    const nextLabel = AUFTRAG_COLUMNS.find(c => c.key === next)?.label ?? next;
    const prevStatus = a.fields.status;
    // optimistic
    // (state is in useDashboardData; use fetchAll for undo)
    try {
      await LivingAppsService.updateAuftraegeEntry(a.record_id, { status: next });
      undoToast(`Auftrag auf „${nextLabel}" gesetzt`, async () => {
        await LivingAppsService.updateAuftraegeEntry(a.record_id, { status: lookupKey(prevStatus) ?? cur });
        fetchAll();
      });
      fetchAll();
    } catch {
      fetchAll();
    }
  }, [fetchAll]);

  // Move kanban card
  const moveCard = useCallback(async (cardId: string, newColumn: string) => {
    const rid = cardId.split(':')[1];
    if (!rid) return;
    const a = auftraege.find(x => x.record_id === rid);
    if (!a) return;
    const prevKey = lookupKey(a.fields.status) ?? 'offen';
    const newLabel = AUFTRAG_COLUMNS.find(c => c.key === newColumn)?.label ?? newColumn;
    try {
      await LivingAppsService.updateAuftraegeEntry(rid, { status: newColumn });
      undoToast(`Status auf „${newLabel}" gesetzt`, async () => {
        await LivingAppsService.updateAuftraegeEntry(rid, { status: prevKey });
        fetchAll();
      });
      fetchAll();
    } catch {
      fetchAll();
    }
  }, [auftraege, fetchAll]);

  // Mark Rechnung as paid
  const markRechnungBezahlt = useCallback(async (r: EnrichedRechnungen) => {
    const prev = r.fields.status;
    try {
      await LivingAppsService.updateRechnungenEntry(r.record_id, { status: 'bezahlt' });
      undoToast(`Rechnung ${r.fields.rechnungsnummer ?? ''} als bezahlt markiert`, async () => {
        await LivingAppsService.updateRechnungenEntry(r.record_id, { status: lookupKey(prev) ?? 'offen' });
        fetchAll();
      });
      fetchAll();
    } catch {
      fetchAll();
    }
  }, [fetchAll]);

  if (loading) return <DashboardSkeleton />;
  if (error) return <DashboardError error={error} onRetry={fetchAll} />;

  // ─── Plain derivations below ─────────────────────────────────────────────
  const today = format(clock, 'yyyy-MM-dd');

  // Context line: name people with Aufträge heute
  const heuteKunden = heuteAuftraege.map(a => (a as EnrichedAuftraege).kundeName ?? a.fields.auftragsnummer ?? '').filter(Boolean);

  let contextLine: string;
  if (auftraege.length === 0) {
    contextLine = 'Noch keine Aufträge — lege den ersten an!';
  } else if (heuteAuftraege.length > 0) {
    contextLine = `Heute geplant: ${namen(heuteKunden)}. ${offeneAuftraege.length > 0 ? offeneAuftraege.length + ' Aufträge noch offen.' : 'Alles im Zeitplan.'}`;
  } else {
    contextLine = offeneAuftraege.length > 0
      ? `${offeneAuftraege.length} offene Aufträge, ${ueberfaelligeRechnungen.length} überfällige Rechnungen.`
      : 'Alle Aufträge abgeschlossen — guter Tag!';
  }

  // Filter cards by statusFilter
  const filteredCards = statusFilter
    ? cards.filter(c => c.column === statusFilter)
    : cards;

  // Aside: Überfällige Rechnungen list
  const rechnungenListItems = ueberfaelligeRechnungen.slice(0, 8).map(r => ({
    id: r.record_id,
    title: `${r.fields.rechnungsnummer ?? 'Rechnung'} · ${r.kundeName ?? ''}`,
    secondLine: (
      <>
        <span className="font-medium text-destructive">Überfällig</span>
        {r.fields.faelligkeitsdatum && (
          <span className="text-muted-foreground"> · fällig {formatDate(r.fields.faelligkeitsdatum)}</span>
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
  }));

  // Aside: Heute geplante Aufträge
  const heuteListItems = heuteAuftraege.slice(0, 8).map(a => ({
    id: a.record_id,
    title: (a as EnrichedAuftraege).kundeName ?? a.fields.auftragsnummer ?? 'Auftrag',
    secondLine: (
      <>
        <span className="text-muted-foreground">{(a as EnrichedAuftraege).fahrzeugName}</span>
        {a.fields.geplanter_termin && (
          <span className="text-muted-foreground"> · {formatDate(a.fields.geplanter_termin)}</span>
        )}
        {a.fields.status?.label && (
          <span className={`ml-1 font-medium ${lookupKey(a.fields.status) === 'offen' ? 'text-warning' : lookupKey(a.fields.status) === 'in_bearbeitung' ? 'text-primary' : 'text-success'}`}>
            {' · '}{a.fields.status.label}
          </span>
        )}
      </>
    ),
    action:
      lookupKey(a.fields.status) !== 'abgeschlossen' && lookupKey(a.fields.status) !== 'storniert'
        ? {
            label: lookupKey(a.fields.status) === 'offen' ? '▶ Starten' : '✓ Fertig',
            onClick: () => void advanceAuftrag(a),
          }
        : undefined,
  }));

  // Empty state
  const isEmpty = auftraege.length === 0;

  return (
    <>
      {/* Page header */}
      <div className="mb-6">
        <h1 className="text-2xl font-bold tracking-tight">{gruss(clock)}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{contextLine}</p>
        <div className="mt-3">
          <button
            className="inline-flex items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
            onClick={() => {
              setAuftragDefaults(undefined);
              setAuftragEditId(undefined);
              setAuftragDialogOpen(true);
            }}
          >
            <IconPlus size={16} className="shrink-0" />
            Neuer Auftrag
          </button>
        </div>
      </div>

      <DashboardGrid
        variant="wide"
        hero={
          ueberfaelligeRechnungen.length > 0
            ? (
              <HeroBanner
                icon={<IconAlertTriangle size={18} />}
                action={{
                  label: 'Als bezahlt markieren',
                  onClick: () => void markRechnungBezahlt(ueberfaelligeRechnungen[0]),
                }}
              >
                <b>{namen(ueberfaelligeRechnungen.map(r => r.kundeName ?? r.fields.rechnungsnummer ?? ''))}</b>
                {ueberfaelligeRechnungen.length === 1 ? ' — 1 Rechnung überfällig' : ` — ${ueberfaelligeRechnungen.length} Rechnungen überfällig`}
                {ueberfaelligeRechnungen[0].fields.faelligkeitsdatum
                  ? `, fällig seit ${formatDate(ueberfaelligeRechnungen[0].fields.faelligkeitsdatum)}`
                  : ''}
                .
              </HeroBanner>
            )
            : undefined
        }
        kpis={
          <StatStrip>
            <StatStripItem
              title="Offen"
              value={offeneAuftraege.length}
              icon={<IconClipboardList size={16} className="shrink-0" />}
              tone={offeneAuftraege.length > 0 ? 'warning' : 'default'}
              onClick={() => setStatusFilter(f => f === 'offen' ? null : 'offen')}
              active={statusFilter === 'offen'}
            />
            <StatStripItem
              title="In Bearbeitung"
              value={auftraege.filter(a => lookupKey(a.fields.status) === 'in_bearbeitung').length}
              icon={<IconCheck size={16} className="shrink-0" />}
              tone="primary"
              onClick={() => setStatusFilter(f => f === 'in_bearbeitung' ? null : 'in_bearbeitung')}
              active={statusFilter === 'in_bearbeitung'}
            />
            <StatStripItem
              title="Überfällige Rechnungen"
              value={ueberfaelligeRechnungen.length}
              icon={<IconReceipt size={16} className="shrink-0" />}
              tone={ueberfaelligeRechnungen.length > 0 ? 'destructive' : 'default'}
            />
            <StatStripItem
              title="Kunden"
              value={kunden.length}
              icon={<IconUsers size={16} className="shrink-0" />}
            />
            <StatStripItem
              title="Fahrzeuge"
              value={fahrzeuge.length}
              icon={<IconCar size={16} className="shrink-0" />}
            />
          </StatStrip>
        }
        primary={
          isEmpty ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border py-16 text-center">
              <IconClipboardList size={48} className="mb-4 text-muted-foreground" stroke={1.5} />
              <p className="mb-1 text-base font-semibold">Noch keine Aufträge</p>
              <p className="mb-4 text-sm text-muted-foreground">Lege den ersten Auftrag an, um loszulegen.</p>
              <button
                className="inline-flex items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
                onClick={() => {
                  setAuftragDefaults(undefined);
                  setAuftragEditId(undefined);
                  setAuftragDialogOpen(true);
                }}
              >
                <IconPlus size={16} className="shrink-0" />
                Ersten Auftrag anlegen
              </button>
            </div>
          ) : (
            <KanbanWidget
              cards={statusFilter ? filteredCards : cards}
              columns={AUFTRAG_COLUMNS}
              defaultCollapsed={['storniert']}
              onCardClick={card => {
                const rid = card.id.split(':')[1] ?? '';
                overlay.replace({ type: 'auftrag', id: rid });
              }}
              onCardMove={moveCard}
              onAddCard={column => {
                setAuftragDefaults({ status: column });
                setAuftragEditId(undefined);
                setAuftragDialogOpen(true);
              }}
            />
          )
        }
        aside={
          <>
            <WorkList
              title="Heute geplant"
              items={heuteListItems}
              onItemClick={id => overlay.replace({ type: 'auftrag', id })}
              empty={{
                text: heuteAuftraege.length === 0
                  ? offeneAuftraege.length > 0
                    ? `Nächster Termin: ${formatDate(offeneAuftraege.sort((a, b) => (a.fields.geplanter_termin ?? '').localeCompare(b.fields.geplanter_termin ?? ''))[0]?.fields.geplanter_termin ?? '')}`
                    : 'Heute keine Termine geplant — ruhiger Tag!'
                  : 'Alles erledigt für heute.',
                action: {
                  label: 'Neuer Auftrag',
                  onClick: () => { setAuftragDefaults({ geplanter_termin: format(clock, "yyyy-MM-dd'T'HH:mm") }); setAuftragDialogOpen(true); },
                },
              }}
            />
            <WorkList
              title="Überfällige Rechnungen"
              items={rechnungenListItems}
              onItemClick={id => overlay.replace({ type: 'rechnung', id })}
              empty={{
                text: 'Alle Rechnungen bezahlt — super!',
                action: {
                  label: 'Neue Rechnung',
                  onClick: () => { setRechnungDefaults(undefined); setRechnungDialogOpen(true); },
                },
              }}
            />
          </>
        }
      />

      {/* ─── Dialogs ──────────────────────────────────────────────────────── */}
      <AuftraegeDialog
        open={auftragDialogOpen}
        onClose={() => setAuftragDialogOpen(false)}
        onSubmit={async fields => {
          if (auftragEditId) {
            await LivingAppsService.updateAuftraegeEntry(auftragEditId, fields);
          } else {
            await LivingAppsService.createAuftraegeEntry(fields);
          }
          fetchAll();
        }}
        defaultValues={auftragDefaults as never}
        recordId={auftragEditId}
        kundenList={kunden}
        fahrzeugeList={fahrzeuge}
        enablePhotoScan={AI_PHOTO_SCAN['Auftraege']}
      />

      <RechnungenDialog
        open={rechnungDialogOpen}
        onClose={() => setRechnungDialogOpen(false)}
        onSubmit={async fields => {
          if (rechnungEditId) {
            await LivingAppsService.updateRechnungenEntry(rechnungEditId, fields);
          } else {
            await LivingAppsService.createRechnungenEntry(fields);
          }
          fetchAll();
        }}
        defaultValues={rechnungDefaults as never}
        recordId={rechnungEditId}
        kundenList={kunden}
        auftraegeList={auftraege}
        enablePhotoScan={AI_PHOTO_SCAN['Rechnungen']}
      />

      {/* ─── Overlay stack ────────────────────────────────────────────────── */}
      <RecordOverlayHost
        overlay={overlay}
        render={top => {
          switch (top.type) {
            case 'auftrag': {
              const a = auftraege.find(x => x.record_id === top.id);
              if (!a) return null;
              const statusKey = lookupKey(a.fields.status);
              const NEXT: Record<string, string> = { offen: 'in_bearbeitung', in_bearbeitung: 'abgeschlossen' };
              const nextKey = NEXT[statusKey ?? ''];
              const nextLabel = nextKey ? AUFTRAG_COLUMNS.find(c => c.key === nextKey)?.label : undefined;
              return (
                <>
                  <RecordHeader
                    title={enrichedAuftraege.find(x => x.record_id === top.id)?.kundeName ?? a.fields.auftragsnummer ?? 'Auftrag'}
                    subtitle={`${a.fields.status?.label ?? ''}${a.fields.geplanter_termin ? ' · ' + formatDate(a.fields.geplanter_termin) : ''}`}
                  />
                  <AuftraegeDetails
                    record={a}
                    kundenList={kunden}
                    onOpenKunden={k => overlay.push({ type: 'kunde', id: k.record_id })}
                    fahrzeugeList={fahrzeuge}
                    onOpenFahrzeuge={f => overlay.push({ type: 'fahrzeug', id: f.record_id })}
                    rechnungenList={rechnungen}
                    onOpenRechnungen={r => overlay.push({ type: 'rechnung', id: r.record_id })}
                    onAddRechnungen={() => {
                      setRechnungDefaults({ auftrag: top.id, kunde: extractRecordId(a.fields.kunde) ?? undefined });
                      setRechnungEditId(undefined);
                      setRechnungDialogOpen(true);
                    }}
                  />
                </>
              );
            }
            case 'kunde': {
              const k = kunden.find(x => x.record_id === top.id);
              if (!k) return null;
              return (
                <>
                  <RecordHeader
                    title={[k.fields.vorname, k.fields.nachname].filter(Boolean).join(' ') || 'Kunde'}
                    subtitle={k.fields.email}
                  />
                  <KundenDetails
                    record={k}
                    fahrzeugeList={fahrzeuge}
                    onOpenFahrzeuge={f => overlay.push({ type: 'fahrzeug', id: f.record_id })}
                    onAddFahrzeuge={() => { /* navigate to fahrzeuge page */ }}
                    auftraegeList={auftraege}
                    onOpenAuftraege={a => overlay.push({ type: 'auftrag', id: a.record_id })}
                    onAddAuftraege={() => {
                      setAuftragDefaults({ kunde: top.id });
                      setAuftragEditId(undefined);
                      setAuftragDialogOpen(true);
                    }}
                    rechnungenList={rechnungen}
                    onOpenRechnungen={r => overlay.push({ type: 'rechnung', id: r.record_id })}
                    onAddRechnungen={() => {
                      setRechnungDefaults({ kunde: top.id });
                      setRechnungEditId(undefined);
                      setRechnungDialogOpen(true);
                    }}
                  />
                </>
              );
            }
            case 'fahrzeug': {
              const f = fahrzeuge.find(x => x.record_id === top.id);
              if (!f) return null;
              return (
                <>
                  <RecordHeader
                    title={`${f.fields.kennzeichen ?? 'Fahrzeug'}${f.fields.marke ? ' · ' + f.fields.marke : ''}`}
                    subtitle={f.fields.modell}
                  />
                  <FahrzeugeDetails
                    record={f}
                    kundenList={kunden}
                    onOpenKunden={k => overlay.push({ type: 'kunde', id: k.record_id })}
                    auftraegeList={auftraege}
                    onOpenAuftraege={a => overlay.push({ type: 'auftrag', id: a.record_id })}
                    onAddAuftraege={() => {
                      setAuftragDefaults({ fahrzeug: top.id });
                      setAuftragEditId(undefined);
                      setAuftragDialogOpen(true);
                    }}
                    jahresinspektionPlanenList={jahresinspektionPlanen}
                    onOpenJahresinspektionPlanen={ji => overlay.push({ type: 'inspektion', id: ji.record_id })}
                    onAddJahresinspektionPlanen={() => overlay.close()}
                  />
                </>
              );
            }
            case 'rechnung': {
              const r = rechnungen.find(x => x.record_id === top.id);
              if (!r) return null;
              return (
                <>
                  <RecordHeader
                    title={r.fields.rechnungsnummer ?? 'Rechnung'}
                    subtitle={`${r.fields.status?.label ?? ''}${r.fields.bruttobetrag != null ? ' · ' + formatCurrency(r.fields.bruttobetrag) : ''}`}
                  />
                  <RechnungenDetails
                    record={r}
                    kundenList={kunden}
                    onOpenKunden={k => overlay.push({ type: 'kunde', id: k.record_id })}
                    auftraegeList={auftraege}
                    onOpenAuftraege={a => overlay.push({ type: 'auftrag', id: a.record_id })}
                    rechnungsPdfErstellenList={rechnungsPdfErstellen}
                    onOpenRechnungsPdfErstellen={p => overlay.push({ type: 'rechnungsPdf', id: p.record_id })}
                    onAddRechnungsPdfErstellen={() => overlay.close()}
                  />
                </>
              );
            }
            case 'rechnungsPdf': {
              const p = rechnungsPdfErstellen.find(x => x.record_id === top.id);
              if (!p) return null;
              return (
                <>
                  <RecordHeader
                    title={`PDF vom ${p.fields.erstellt_am ? formatDate(p.fields.erstellt_am) : '—'}`}
                    subtitle={p.fields.erstellt_von}
                  />
                  <RechnungsPdfErstellenDetails
                    record={p}
                    rechnungenList={rechnungen}
                    onOpenRechnungen={r => overlay.push({ type: 'rechnung', id: r.record_id })}
                  />
                </>
              );
            }
            case 'inspektion': {
              const ji = jahresinspektionPlanen.find(x => x.record_id === top.id);
              if (!ji) return null;
              const enriched = enrichedJahresinspektionPlanen.find(x => x.record_id === top.id);
              return (
                <>
                  <RecordHeader
                    title={`Jahresinspektion${enriched?.fahrzeugName ? ' · ' + enriched.fahrzeugName : ''}`}
                    subtitle={ji.fields.wunschtermin ? formatDate(ji.fields.wunschtermin) : undefined}
                  />
                  <JahresinspektionPlanenDetails
                    record={ji}
                    fahrzeugeList={fahrzeuge}
                    onOpenFahrzeuge={f => overlay.push({ type: 'fahrzeug', id: f.record_id })}
                  />
                </>
              );
            }
            default:
              return null;
          }
        }}
        footer={top => {
          if (top.type === 'auftrag') {
            const a = auftraege.find(x => x.record_id === top.id);
            if (!a) return undefined;
            const statusKey = lookupKey(a.fields.status);
            const NEXT: Record<string, string> = { offen: 'in_bearbeitung', in_bearbeitung: 'abgeschlossen' };
            const nextKey = NEXT[statusKey ?? ''];
            if (!nextKey) return undefined;
            const nextLabel = AUFTRAG_COLUMNS.find(c => c.key === nextKey)?.label ?? nextKey;
            return {
              label: nextKey === 'in_bearbeitung' ? '▶ Auftrag starten' : `✓ Als „${nextLabel}" markieren`,
              onClick: () => void advanceAuftrag(a).then(() => overlay.close()),
            };
          }
          if (top.type === 'rechnung') {
            const r = rechnungen.find(x => x.record_id === top.id);
            if (!r) return undefined;
            const key = lookupKey(r.fields.status);
            if (key === 'bezahlt' || key === 'storniert') return undefined;
            return {
              label: '✓ Als bezahlt markieren',
              onClick: () => void markRechnungBezahlt(enrichedRechnungen.find(x => x.record_id === top.id)!).then(() => overlay.close()),
            };
          }
          return undefined;
        }}
        onEdit={top => {
          if (top.type === 'auftrag') {
            const a = auftraege.find(x => x.record_id === top.id);
            if (!a) return;
            setAuftragDefaults(a.fields as never);
            setAuftragEditId(a.record_id);
            setAuftragDialogOpen(true);
          } else if (top.type === 'rechnung') {
            const r = rechnungen.find(x => x.record_id === top.id);
            if (!r) return;
            setRechnungDefaults(r.fields as never);
            setRechnungEditId(r.record_id);
            setRechnungDialogOpen(true);
          }
        }}
      />
    </>
  );
}
