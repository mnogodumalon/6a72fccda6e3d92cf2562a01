import { useState, useMemo, useCallback } from 'react';
import { format, isBefore, startOfDay } from 'date-fns';
import { useDashboardData } from '@/hooks/useDashboardData';
import { enrichAuftraege, enrichRechnungen } from '@/lib/enrich';
import type { EnrichedAuftraege, EnrichedRechnungen } from '@/types/enriched';
import type { Auftraege, Rechnungen } from '@/types/app';
import { LOOKUP_OPTIONS } from '@/types/app';
import { LivingAppsService, extractRecordId } from '@/services/livingAppsService';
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
} from '@/components/widgets/RecordView';
import { AuftraegeDetails } from '@/components/details/AuftraegeDetails';
import { RechnungenDetails } from '@/components/details/RechnungenDetails';
import { KundenDetails } from '@/components/details/KundenDetails';
import { FahrzeugeDetails } from '@/components/details/FahrzeugeDetails';
import { JahresinspektionPlanenDetails } from '@/components/details/JahresinspektionPlanenDetails';
import { RechnungsPdfErstellenDetails } from '@/components/details/RechnungsPdfErstellenDetails';
import { AuftraegeDialog } from '@/components/dialogs/AuftraegeDialog';
import { RechnungenDialog } from '@/components/dialogs/RechnungenDialog';
import type { AuftraegeDialogDefaults } from '@/components/dialogs/AuftraegeDialog';
import type { RechnungenDialogDefaults } from '@/components/dialogs/RechnungenDialog';
import { AI_PHOTO_SCAN, AI_PHOTO_LOCATION } from '@/config/ai-features';
import { IconAlertTriangle, IconPlus } from '@tabler/icons-react';

// ─── Overlay item type union ──────────────────────────────────────────────────
type OverlayItem =
  | { type: 'auftrag'; id: string }
  | { type: 'rechnung'; id: string }
  | { type: 'kunde'; id: string }
  | { type: 'fahrzeug'; id: string }
  | { type: 'jahresinspektion'; id: string }
  | { type: 'rechnungspdf'; id: string };

// ─── Kanban columns from schema ───────────────────────────────────────────────
const AUFTRAG_COLUMNS: KanbanColumn[] = (LOOKUP_OPTIONS['auftraege']?.['status'] ?? []).map(o => ({
  key: o.key,
  label: o.label,
}));

function toneForAuftragStatus(status: string | undefined): KanbanTone {
  if (status === 'abgeschlossen') return 'success';
  if (status === 'in_bearbeitung') return 'primary';
  if (status === 'storniert') return 'default';
  return 'warning'; // offen → needs attention
}

export default function DashboardOverview() {
  const clock = useClock();

  const {
    kunden, fahrzeuge, auftraege, rechnungen, jahresinspektionPlanen, rechnungsPdfErstellen,
    kundenMap, fahrzeugeMap, auftraegeMap, rechnungenMap,
    loading, error, fetchAll,
  } = useDashboardData();

  // ─── Overlay stack ─────────────────────────────────────────────────────────
  const overlay = useRecordOverlayStack<OverlayItem>();

  // ─── Dialog state ──────────────────────────────────────────────────────────
  const [auftragDialog, setAuftragDialog] = useState<{ open: boolean; defaults?: AuftraegeDialogDefaults; recordId?: string }>({ open: false });
  const [rechnungDialog, setRechnungDialog] = useState<{ open: boolean; defaults?: RechnungenDialogDefaults; recordId?: string }>({ open: false });

  // ─── Optimistic state ──────────────────────────────────────────────────────
  const [optimisticAuftraege, setOptimisticAuftraege] = useState<Auftraege[] | null>(null);
  const [optimisticRechnungen, setOptimisticRechnungen] = useState<Rechnungen[] | null>(null);

  // ─── Enrichment (optimistic-aware, must be hooks, above early returns) ────
  const displayEnrichedAuftraege = useMemo(
    () => enrichAuftraege(optimisticAuftraege ?? auftraege, { kundenMap, fahrzeugeMap }),
    [optimisticAuftraege, auftraege, kundenMap, fahrzeugeMap],
  );
  const displayEnrichedRechnungen = useMemo(
    () => enrichRechnungen(optimisticRechnungen ?? rechnungen, { kundenMap, auftraegeMap }),
    [optimisticRechnungen, rechnungen, kundenMap, auftraegeMap],
  );

  // ─── Advance Auftrag status ────────────────────────────────────────────────
  const advanceAuftrag = useCallback(async (a: Auftraege | EnrichedAuftraege) => {
    const currentKey = lookupKey(a.fields.status);
    const nextKey = currentKey === 'offen' ? 'in_bearbeitung'
      : currentKey === 'in_bearbeitung' ? 'abgeschlossen'
      : null;
    if (!nextKey) return;

    const nextLabel = LOOKUP_OPTIONS['auftraege']?.['status']?.find(o => o.key === nextKey)?.label ?? nextKey;
    const snapBefore = auftraege;

    setOptimisticAuftraege(
      (optimisticAuftraege ?? auftraege).map(r =>
        r.record_id === a.record_id
          ? { ...r, fields: { ...r.fields, status: { key: nextKey, label: nextLabel } } }
          : r,
      ),
    );

    try {
      await LivingAppsService.updateAuftraegeEntry(a.record_id, { status: nextKey });
      undoToast(`Auftrag auf „${nextLabel}" gesetzt`, async () => {
        setOptimisticAuftraege(snapBefore);
        await LivingAppsService.updateAuftraegeEntry(a.record_id, { status: currentKey ?? 'offen' });
        setOptimisticAuftraege(null);
      });
    } catch {
      setOptimisticAuftraege(null);
      await fetchAll();
    }
  }, [auftraege, optimisticAuftraege, fetchAll]);

  // ─── Mark Rechnung as bezahlt ──────────────────────────────────────────────
  const markRechnungBezahlt = useCallback(async (r: Rechnungen | EnrichedRechnungen) => {
    const snapBefore = rechnungen;
    const prevKey = lookupKey(r.fields.status) ?? 'offen';
    setOptimisticRechnungen(
      (optimisticRechnungen ?? rechnungen).map(x =>
        x.record_id === r.record_id
          ? { ...x, fields: { ...x.fields, status: { key: 'bezahlt', label: 'Bezahlt' } } }
          : x,
      ),
    );
    try {
      await LivingAppsService.updateRechnungenEntry(r.record_id, { status: 'bezahlt' });
      undoToast(`Rechnung ${r.fields.rechnungsnummer ?? ''} als bezahlt markiert`, async () => {
        setOptimisticRechnungen(snapBefore);
        await LivingAppsService.updateRechnungenEntry(r.record_id, { status: prevKey });
        setOptimisticRechnungen(null);
      });
    } catch {
      setOptimisticRechnungen(null);
      await fetchAll();
    }
  }, [rechnungen, optimisticRechnungen, fetchAll]);

  // ─── Kanban card move ──────────────────────────────────────────────────────
  const handleCardMove = useCallback(async (cardId: string, newColumn: string) => {
    const auftragId = cardId.split(':')[1] ?? '';
    const auftrag = auftraege.find(a => a.record_id === auftragId);
    if (!auftrag) return;

    const newLabel = LOOKUP_OPTIONS['auftraege']?.['status']?.find(o => o.key === newColumn)?.label ?? newColumn;
    const prevStatus = auftrag.fields.status;
    const snapBefore = auftraege;

    setOptimisticAuftraege(
      (optimisticAuftraege ?? auftraege).map(a =>
        a.record_id === auftragId
          ? { ...a, fields: { ...a.fields, status: { key: newColumn, label: newLabel } } }
          : a,
      ),
    );

    try {
      await LivingAppsService.updateAuftraegeEntry(auftragId, { status: newColumn });
      undoToast(`Auftrag nach „${newLabel}" verschoben`, async () => {
        setOptimisticAuftraege(snapBefore);
        await LivingAppsService.updateAuftraegeEntry(auftragId, { status: lookupKey(prevStatus) ?? 'offen' });
        setOptimisticAuftraege(null);
      });
    } catch {
      setOptimisticAuftraege(null);
      await fetchAll();
    }
  }, [auftraege, optimisticAuftraege, fetchAll]);

  // ─── Early returns (all hooks ABOVE) ──────────────────────────────────────
  if (loading) return <DashboardSkeleton />;
  if (error) return <DashboardError error={error} onRetry={fetchAll} />;

  // ─── Plain derivations (no hooks below) ───────────────────────────────────
  const today = format(clock, 'yyyy-MM-dd');

  const displayAuftraege = optimisticAuftraege ?? auftraege;
  const displayRechnungen = optimisticRechnungen ?? rechnungen;

  const offeneAuftraege = displayAuftraege.filter(a => lookupKey(a.fields.status) === 'offen');
  const inBearbeitungAuftraege = displayAuftraege.filter(a => lookupKey(a.fields.status) === 'in_bearbeitung');

  const ueberfaelligeRechnungen = displayRechnungen.filter(r => {
    const statusKey = lookupKey(r.fields.status);
    if (statusKey === 'bezahlt' || statusKey === 'storniert') return false;
    if (!r.fields.faelligkeitsdatum) return false;
    return isBefore(new Date(r.fields.faelligkeitsdatum), startOfDay(clock));
  });

  const offeneRechnungen = displayRechnungen.filter(r => {
    const statusKey = lookupKey(r.fields.status);
    return statusKey === 'offen' || statusKey === 'ueberfaellig';
  });

  // Heute fällige Aufträge
  const heuteAuftraege = displayEnrichedAuftraege.filter(a => {
    if (!a.fields.geplanter_termin) return false;
    const statusKey = lookupKey(a.fields.status);
    return a.fields.geplanter_termin.startsWith(today)
      && statusKey !== 'abgeschlossen'
      && statusKey !== 'storniert';
  });

  // Context line
  const terminHeute = heuteAuftraege.length;
  const ueberfaelligCount = ueberfaelligeRechnungen.length;
  let contextLine = '';
  if (terminHeute > 0 && ueberfaelligCount > 0) {
    const auftragsNamen = namen(heuteAuftraege.map(a => a.kundeName ?? a.fields.auftragsnummer ?? ''));
    contextLine = `Heute ${terminHeute === 1 ? 'ein Auftrag' : `${terminHeute} Aufträge`} für ${auftragsNamen} — ${ueberfaelligCount} Rechnung${ueberfaelligCount !== 1 ? 'en' : ''} überfällig.`;
  } else if (terminHeute > 0) {
    const auftragsNamen = namen(heuteAuftraege.map(a => a.kundeName ?? a.fields.auftragsnummer ?? ''));
    contextLine = `Heute ${terminHeute === 1 ? 'ein Auftrag' : `${terminHeute} Aufträge`} geplant — ${auftragsNamen}.`;
  } else if (ueberfaelligCount > 0) {
    contextLine = `${ueberfaelligCount} Rechnung${ueberfaelligCount !== 1 ? 'en' : ''} überfällig — bitte prüfen.`;
  } else {
    contextLine = 'Alles im grünen Bereich — keine überfälligen Vorgänge.';
  }

  // Kanban cards
  const kanbanCards: KanbanCard[] = displayEnrichedAuftraege.map(a => {
    const statusKey = lookupKey(a.fields.status) ?? 'offen';
    return {
      id: `auftrag:${a.record_id}`,
      column: statusKey,
      title: `${a.kundeName ?? a.fields.auftragsnummer ?? '—'}${a.fahrzeugName ? ` · ${a.fahrzeugName}` : ''}`,
      subtitle: a.fields.geplanter_termin
        ? formatDate(a.fields.geplanter_termin)
        : a.fields.arbeitsbeschreibung?.slice(0, 60),
      tone: toneForAuftragStatus(statusKey),
    };
  });

  // Next action for Auftrag overlay footer
  const getNextAuftragAction = (a: Auftraege) => {
    const key = lookupKey(a.fields.status);
    if (key === 'abgeschlossen' || key === 'storniert') return null;
    const nextLabel = key === 'offen' ? '→ In Bearbeitung' : '✓ Abschließen';
    return { label: nextLabel, onClick: () => advanceAuftrag(a) };
  };

  return (
    <>
      {/* Page header */}
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-foreground">{gruss(clock)}</h1>
        <p className="text-muted-foreground mt-1">{contextLine}</p>
        <div className="mt-3 flex gap-2 flex-wrap">
          <button
            className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground hover:bg-primary/90"
            onClick={() => setAuftragDialog({ open: true })}
          >
            <IconPlus size={16} className="shrink-0" />
            Neuer Auftrag
          </button>
          <button
            className="inline-flex items-center gap-1.5 rounded-md border border-input bg-background px-3 py-1.5 text-sm font-medium hover:bg-accent"
            onClick={() => setRechnungDialog({ open: true })}
          >
            <IconPlus size={16} className="shrink-0" />
            Neue Rechnung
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
              <b>{ueberfaelligeRechnungen.length === 1
                ? `Rechnung ${ueberfaelligeRechnungen[0].fields.rechnungsnummer ?? ''}`
                : `${ueberfaelligeRechnungen.length} Rechnungen`
              }</b> überfällig —{' '}
              {ueberfaelligeRechnungen.length === 1
                ? `fällig war ${formatDate(ueberfaelligeRechnungen[0].fields.faelligkeitsdatum)}, Betrag: ${
                    ueberfaelligeRechnungen[0].fields.bruttobetrag != null
                      ? formatCurrency(ueberfaelligeRechnungen[0].fields.bruttobetrag)
                      : '—'
                  }`
                : `darunter ${namen(ueberfaelligeRechnungen.map(r => r.fields.rechnungsnummer ?? ''))}`
              }
            </HeroBanner>
          ) : undefined
        }
        kpis={
          <StatStrip>
            <StatStripItem
              title="Offen"
              value={offeneAuftraege.length}
              tone={offeneAuftraege.length > 0 ? 'warning' : 'default'}
            />
            <StatStripItem
              title="In Bearbeitung"
              value={inBearbeitungAuftraege.length}
              tone={inBearbeitungAuftraege.length > 0 ? 'primary' : 'default'}
            />
            <StatStripItem
              title="Überfällige Rechnungen"
              value={ueberfaelligeRechnungen.length}
              tone={ueberfaelligeRechnungen.length > 0 ? 'destructive' : 'default'}
            />
            <StatStripItem
              title="Offene Rechnungen"
              value={offeneRechnungen.length}
              tone={offeneRechnungen.length > 5 ? 'warning' : 'default'}
            />
          </StatStrip>
        }
        primary={
          <KanbanWidget
            columns={AUFTRAG_COLUMNS}
            cards={kanbanCards}
            defaultCollapsed={['storniert']}
            onCardClick={card => {
              const id = card.id.split(':')[1] ?? '';
              overlay.replace({ type: 'auftrag', id });
            }}
            onCardMove={handleCardMove}
            onAddCard={column => setAuftragDialog({ open: true, defaults: { status: column } })}
          />
        }
        aside={
          <>
            <WorkList
              title="Heute fällig"
              items={heuteAuftraege.map(a => ({
                id: `auftrag:${a.record_id}`,
                title: `${a.kundeName ?? a.fields.auftragsnummer ?? '—'}${a.fahrzeugName ? ` · ${a.fahrzeugName}` : ''}`,
                secondLine: (
                  <>
                    <span className="font-medium text-primary">Heute</span>
                    {a.fields.geplanter_termin && (
                      <span className="text-muted-foreground"> · {formatDate(a.fields.geplanter_termin)}</span>
                    )}
                  </>
                ),
                action: (lookupKey(a.fields.status) !== 'abgeschlossen' && lookupKey(a.fields.status) !== 'storniert')
                  ? {
                      label: lookupKey(a.fields.status) === 'offen' ? '→ Bearbeiten' : '✓ Fertig',
                      onClick: () => advanceAuftrag(a),
                    }
                  : undefined,
              }))}
              onItemClick={id => {
                const auftragId = id.split(':')[1] ?? id;
                overlay.replace({ type: 'auftrag', id: auftragId });
              }}
              empty={{
                text: offeneAuftraege.length > 0
                  ? `${offeneAuftraege.length} offene Aufträge warten`
                  : 'Keine Aufträge für heute',
                action: { label: 'Neuer Auftrag', onClick: () => setAuftragDialog({ open: true }) },
              }}
            />
            <WorkList
              title="Überfällige Rechnungen"
              items={ueberfaelligeRechnungen.slice(0, 6).map(r => {
                const enriched = displayEnrichedRechnungen.find(e => e.record_id === r.record_id);
                return {
                  id: `rechnung:${r.record_id}`,
                  title: `${r.fields.rechnungsnummer ?? '—'} · ${enriched?.kundeName ?? '—'}`,
                  secondLine: (
                    <>
                      <span className="font-medium text-destructive">Überfällig</span>
                      {r.fields.faelligkeitsdatum && (
                        <span className="text-muted-foreground"> · fällig {formatDate(r.fields.faelligkeitsdatum)}</span>
                      )}
                    </>
                  ),
                  action: {
                    label: '✓ Bezahlt',
                    onClick: () => markRechnungBezahlt(r),
                  },
                };
              })}
              onItemClick={id => {
                const rechnungId = id.split(':')[1] ?? id;
                overlay.replace({ type: 'rechnung', id: rechnungId });
              }}
              empty={{
                text: offeneRechnungen.length > 0
                  ? `${offeneRechnungen.length} offene Rechnungen — alle pünktlich`
                  : 'Alle Rechnungen bezahlt',
                action: { label: 'Neue Rechnung', onClick: () => setRechnungDialog({ open: true }) },
              }}
            />
          </>
        }
      />

      {/* ─── Overlay host ─────────────────────────────────────────────────── */}
      <RecordOverlayHost
        overlay={overlay}
        render={top => {
          if (top.type === 'auftrag') {
            const a = auftraege.find(x => x.record_id === top.id);
            if (!a) return null;
            return (
              <>
                <RecordHeader
                  title={a.fields.auftragsnummer ?? 'Auftrag'}
                  subtitle={a.fields.arbeitsbeschreibung?.slice(0, 80)}
                  badges={
                    a.fields.status ? (
                      <span className="inline-flex items-center rounded-full bg-muted px-2 py-0.5 text-xs font-medium">
                        {a.fields.status.label}
                      </span>
                    ) : undefined
                  }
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
                    const kundeId = extractRecordId(a.fields.kunde);
                    setRechnungDialog({
                      open: true,
                      defaults: {
                        auftrag: a.record_id,
                        ...(kundeId ? { kunde: kundeId } : {}),
                      },
                    });
                  }}
                />
              </>
            );
          }
          if (top.type === 'rechnung') {
            const r = rechnungen.find(x => x.record_id === top.id);
            if (!r) return null;
            return (
              <>
                <RecordHeader
                  title={r.fields.rechnungsnummer ?? 'Rechnung'}
                  subtitle={r.fields.rechnungsdatum ? `Datum: ${formatDate(r.fields.rechnungsdatum)}` : undefined}
                  badges={
                    r.fields.status ? (
                      <span className="inline-flex items-center rounded-full bg-muted px-2 py-0.5 text-xs font-medium">
                        {r.fields.status.label}
                      </span>
                    ) : undefined
                  }
                />
                <RechnungenDetails
                  record={r}
                  kundenList={kunden}
                  onOpenKunden={k => overlay.push({ type: 'kunde', id: k.record_id })}
                  auftraegeList={auftraege}
                  onOpenAuftraege={a => overlay.push({ type: 'auftrag', id: a.record_id })}
                  rechnungsPdfErstellenList={rechnungsPdfErstellen}
                  onOpenRechnungsPdfErstellen={p => overlay.push({ type: 'rechnungspdf', id: p.record_id })}
                  onAddRechnungsPdfErstellen={() => {}}
                />
              </>
            );
          }
          if (top.type === 'kunde') {
            const k = kunden.find(x => x.record_id === top.id);
            if (!k) return null;
            return (
              <>
                <RecordHeader
                  title={`${k.fields.vorname ?? ''} ${k.fields.nachname ?? ''}`.trim() || 'Kunde'}
                  subtitle={[k.fields.email, k.fields.telefon].filter(Boolean).join(' · ')}
                />
                <KundenDetails
                  record={k}
                  fahrzeugeList={fahrzeuge}
                  onOpenFahrzeuge={f => overlay.push({ type: 'fahrzeug', id: f.record_id })}
                  onAddFahrzeuge={() => {}}
                  auftraegeList={auftraege}
                  onOpenAuftraege={a => overlay.push({ type: 'auftrag', id: a.record_id })}
                  onAddAuftraege={() => setAuftragDialog({ open: true, defaults: { kunde: k.record_id } })}
                  rechnungenList={rechnungen}
                  onOpenRechnungen={r => overlay.push({ type: 'rechnung', id: r.record_id })}
                  onAddRechnungen={() => setRechnungDialog({ open: true, defaults: { kunde: k.record_id } })}
                />
              </>
            );
          }
          if (top.type === 'fahrzeug') {
            const f = fahrzeuge.find(x => x.record_id === top.id);
            if (!f) return null;
            return (
              <>
                <RecordHeader
                  title={f.fields.kennzeichen ?? 'Fahrzeug'}
                  subtitle={[f.fields.marke, f.fields.modell, f.fields.baujahr?.toString()].filter(Boolean).join(' · ')}
                />
                <FahrzeugeDetails
                  record={f}
                  kundenList={kunden}
                  onOpenKunden={k => overlay.push({ type: 'kunde', id: k.record_id })}
                  auftraegeList={auftraege}
                  onOpenAuftraege={a => overlay.push({ type: 'auftrag', id: a.record_id })}
                  onAddAuftraege={() => setAuftragDialog({ open: true, defaults: { fahrzeug: f.record_id } })}
                  jahresinspektionPlanenList={jahresinspektionPlanen}
                  onOpenJahresinspektionPlanen={j => overlay.push({ type: 'jahresinspektion', id: j.record_id })}
                  onAddJahresinspektionPlanen={() => {}}
                />
              </>
            );
          }
          if (top.type === 'jahresinspektion') {
            const j = jahresinspektionPlanen.find(x => x.record_id === top.id);
            if (!j) return null;
            return (
              <>
                <RecordHeader
                  title="Jahresinspektion"
                  subtitle={j.fields.wunschtermin ? formatDate(j.fields.wunschtermin) : undefined}
                />
                <JahresinspektionPlanenDetails
                  record={j}
                  fahrzeugeList={fahrzeuge}
                  onOpenFahrzeuge={f => overlay.push({ type: 'fahrzeug', id: f.record_id })}
                />
              </>
            );
          }
          if (top.type === 'rechnungspdf') {
            const p = rechnungsPdfErstellen.find(x => x.record_id === top.id);
            if (!p) return null;
            return (
              <>
                <RecordHeader
                  title="Rechnungs-PDF"
                  subtitle={p.fields.erstellt_am ? `Erstellt: ${formatDate(p.fields.erstellt_am)}` : undefined}
                />
                <RechnungsPdfErstellenDetails
                  record={p}
                  rechnungenList={rechnungen}
                  onOpenRechnungen={r => overlay.push({ type: 'rechnung', id: r.record_id })}
                />
              </>
            );
          }
          return null;
        }}
        footer={top => {
          if (top.type === 'auftrag') {
            const a = auftraege.find(x => x.record_id === top.id);
            if (!a) return null;
            return getNextAuftragAction(a);
          }
          if (top.type === 'rechnung') {
            const r = rechnungen.find(x => x.record_id === top.id);
            if (!r) return null;
            const statusKey = lookupKey(r.fields.status);
            if (statusKey === 'bezahlt' || statusKey === 'storniert') return null;
            return {
              label: 'Als bezahlt markieren',
              onClick: () => markRechnungBezahlt(r),
            };
          }
          return null;
        }}
        onEdit={top => {
          if (top.type === 'auftrag') {
            const a = auftraege.find(x => x.record_id === top.id);
            if (!a) return;
            setAuftragDialog({ open: true, defaults: a.fields as AuftraegeDialogDefaults, recordId: a.record_id });
            overlay.close();
          }
          if (top.type === 'rechnung') {
            const r = rechnungen.find(x => x.record_id === top.id);
            if (!r) return;
            setRechnungDialog({ open: true, defaults: r.fields as RechnungenDialogDefaults, recordId: r.record_id });
            overlay.close();
          }
        }}
      />

      {/* ─── Dialogs ──────────────────────────────────────────────────────── */}
      <AuftraegeDialog
        open={auftragDialog.open}
        onClose={() => setAuftragDialog({ open: false })}
        onSubmit={async fields => {
          if (auftragDialog.recordId) {
            await LivingAppsService.updateAuftraegeEntry(auftragDialog.recordId, fields);
          } else {
            await LivingAppsService.createAuftraegeEntry(fields);
          }
          setOptimisticAuftraege(null);
          await fetchAll();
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
          setOptimisticRechnungen(null);
          await fetchAll();
        }}
        defaultValues={rechnungDialog.defaults}
        recordId={rechnungDialog.recordId}
        kundenList={kunden}
        auftraegeList={auftraege}
        enablePhotoScan={AI_PHOTO_SCAN['Rechnungen']}
        enablePhotoLocation={AI_PHOTO_LOCATION['Rechnungen']}
      />
    </>
  );
}
