import { useState, useMemo, useCallback } from 'react';
import { useDashboardData } from '@/hooks/useDashboardData';
import { enrichFahrzeuge, enrichAuftraege, enrichRechnungen, enrichJahresinspektionPlanen, enrichRechnungsPdfErstellen } from '@/lib/enrich';
import type { EnrichedAuftraege, EnrichedRechnungen } from '@/types/enriched';
import type { Kunden, Fahrzeuge, Auftraege, Rechnungen, JahresinspektionPlanen, RechnungsPdfErstellen } from '@/types/app';
import { APP_IDS, LOOKUP_OPTIONS } from '@/types/app';
import { LivingAppsService, extractRecordId, createRecordUrl } from '@/services/livingAppsService';
import { formatDate, formatCurrency, lookupKey } from '@/lib/formatters';
import { DashboardSkeleton, DashboardError } from '@/components/DashboardStates';
import { DashboardGrid } from '@/components/DashboardGrid';
import { WorkList } from '@/components/WorkList';
import { HeroBanner } from '@/components/HeroBanner';
import { StatStrip, StatStripItem } from '@/components/StatCard';
import { KanbanWidget, type KanbanCard, type KanbanColumn, type KanbanTone } from '@/components/widgets/KanbanWidget';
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
import { JahresinspektionPlanenDetails } from '@/components/details/JahresinspektionPlanenDetails';
import { RechnungsPdfErstellenDetails } from '@/components/details/RechnungsPdfErstellenDetails';
import { AuftraegeDialog } from '@/components/dialogs/AuftraegeDialog';
import { RechnungenDialog } from '@/components/dialogs/RechnungenDialog';
import { FahrzeugeDialog } from '@/components/dialogs/FahrzeugeDialog';
import { KundenDialog } from '@/components/dialogs/KundenDialog';
import { JahresinspektionPlanenDialog } from '@/components/dialogs/JahresinspektionPlanenDialog';
import { RechnungsPdfErstellenDialog } from '@/components/dialogs/RechnungsPdfErstellenDialog';
import type { AuftraegeDialogDefaults } from '@/components/dialogs/AuftraegeDialog';
import type { RechnungenDialogDefaults } from '@/components/dialogs/RechnungenDialog';
import type { JahresinspektionPlanenDialogDefaults } from '@/components/dialogs/JahresinspektionPlanenDialog';
import type { RechnungsPdfErstellenDialogDefaults } from '@/components/dialogs/RechnungsPdfErstellenDialog';
import { AI_PHOTO_SCAN } from '@/config/ai-features';
import { useClock, gruss, namen, undoToast } from '@/lib/polish';
import { format, isBefore, isAfter, parseISO } from 'date-fns';
import { IconAlertTriangle, IconPlus, IconCar, IconFileInvoice, IconTool } from '@tabler/icons-react';

type OverlayItem =
  | { type: 'auftrag'; record: Auftraege }
  | { type: 'rechnung'; record: Rechnungen }
  | { type: 'fahrzeug'; record: Fahrzeuge }
  | { type: 'kunde'; record: Kunden }
  | { type: 'inspektion'; record: JahresinspektionPlanen }
  | { type: 'pdferstellen'; record: RechnungsPdfErstellen };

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

  const overlay = useRecordOverlayStack<OverlayItem>();

  // Dialog state
  const [auftragDialogOpen, setAuftragDialogOpen] = useState(false);
  const [auftragDefaults, setAuftragDefaults] = useState<AuftraegeDialogDefaults | undefined>(undefined);
  const [editingAuftrag, setEditingAuftrag] = useState<Auftraege | undefined>(undefined);

  const [rechnungDialogOpen, setRechnungDialogOpen] = useState(false);
  const [rechnungDefaults, setRechnungDefaults] = useState<RechnungenDialogDefaults | undefined>(undefined);
  const [editingRechnung, setEditingRechnung] = useState<Rechnungen | undefined>(undefined);

  const [fahrzeugDialogOpen, setFahrzeugDialogOpen] = useState(false);
  const [editingFahrzeug, setEditingFahrzeug] = useState<Fahrzeuge | undefined>(undefined);

  const [kundeDialogOpen, setKundeDialogOpen] = useState(false);
  const [editingKunde, setEditingKunde] = useState<Kunden | undefined>(undefined);

  const [inspektionDialogOpen, setInspektionDialogOpen] = useState(false);
  const [inspektionDefaults, setInspektionDefaults] = useState<JahresinspektionPlanenDialogDefaults | undefined>(undefined);
  const [editingInspektion, setEditingInspektion] = useState<JahresinspektionPlanen | undefined>(undefined);

  const [pdfDialogOpen, setPdfDialogOpen] = useState(false);
  const [pdfDefaults, setPdfDefaults] = useState<RechnungsPdfErstellenDialogDefaults | undefined>(undefined);
  const [editingPdf, setEditingPdf] = useState<RechnungsPdfErstellen | undefined>(undefined);

  // Filter state
  const [auftragFilter, setAuftragFilter] = useState<string | null>(null);

  // Kanban cards
  const kanbanCards = useMemo<KanbanCard[]>(
    () =>
      enrichedAuftraege.map(a => {
        const status = lookupKey(a.fields.status) ?? 'offen';
        const kundeName = a.kundeName ?? a.fields.auftragsnummer ?? 'Auftrag';
        const fahrzeugLabel = a.fahrzeugName ?? '';
        return {
          id: `auftrag:${a.record_id}`,
          column: status,
          title: kundeName,
          subtitle: [fahrzeugLabel || undefined, a.fields.geplanter_termin ? formatDate(a.fields.geplanter_termin) : undefined]
            .filter(Boolean).join(' · ') || undefined,
          tone: toneForAuftragStatus(status),
        };
      }),
    [enrichedAuftraege],
  );

  const filteredCards = useMemo(
    () => auftragFilter ? kanbanCards.filter(c => c.column === auftragFilter) : kanbanCards,
    [kanbanCards, auftragFilter],
  );

  // KPIs
  const today = format(clock, 'yyyy-MM-dd');
  const offeneAuftraege = useMemo(
    () => auftraege.filter(a => lookupKey(a.fields.status) === 'offen'),
    [auftraege],
  );
  const inBearbeitung = useMemo(
    () => auftraege.filter(a => lookupKey(a.fields.status) === 'in_bearbeitung'),
    [auftraege],
  );
  const ueberfaelligeRechnungen = useMemo(
    () => enrichedRechnungen.filter(r =>
      lookupKey(r.fields.status) === 'ueberfaellig' ||
      (lookupKey(r.fields.status) === 'offen' && r.fields.faelligkeitsdatum && r.fields.faelligkeitsdatum < today)
    ),
    [enrichedRechnungen, today],
  );
  const offeneRechnungen = useMemo(
    () => enrichedRechnungen.filter(r => lookupKey(r.fields.status) === 'offen'),
    [enrichedRechnungen],
  );

  // Move card handler (optimistic)
  const moveCard = useCallback(async (cardId: string, newColumn: string) => {
    const rid = cardId.split(':')[1];
    if (!rid) return;
    const rec = auftraege.find(a => a.record_id === rid);
    if (!rec) return;
    const oldStatus = lookupKey(rec.fields.status) ?? 'offen';
    const newLabel = LOOKUP_OPTIONS['auftraege']?.['status']?.find(o => o.key === newColumn)?.label ?? newColumn;
    // Optimistic
    const snapshot = { ...rec, fields: { ...rec.fields } };
    void snapshot; // used in undo
    try {
      await LivingAppsService.updateAuftraegeEntry(rid, { status: newColumn });
      undoToast(`Status auf „${newLabel}" gesetzt`, async () => {
        await LivingAppsService.updateAuftraegeEntry(rid, { status: oldStatus });
        fetchAll();
      });
      fetchAll();
    } catch {
      fetchAll();
    }
  }, [auftraege, fetchAll]);

  // Advance Auftrag status helper
  const advanceAuftrag = useCallback(async (a: Auftraege) => {
    const currentKey = lookupKey(a.fields.status);
    const nextMap: Record<string, string> = {
      offen: 'in_bearbeitung',
      in_bearbeitung: 'abgeschlossen',
    };
    const next = nextMap[currentKey ?? ''];
    if (!next) return;
    const nextLabel = LOOKUP_OPTIONS['auftraege']?.['status']?.find(o => o.key === next)?.label ?? next;
    await LivingAppsService.updateAuftraegeEntry(a.record_id, { status: next });
    undoToast(`Auftrag → „${nextLabel}"`, async () => {
      await LivingAppsService.updateAuftraegeEntry(a.record_id, { status: currentKey ?? 'offen' });
      fetchAll();
    });
    fetchAll();
  }, [fetchAll]);

  // Mark Rechnung as bezahlt
  const markBezahlt = useCallback(async (r: Rechnungen) => {
    const oldStatus = lookupKey(r.fields.status) ?? 'offen';
    await LivingAppsService.updateRechnungenEntry(r.record_id, { status: 'bezahlt' });
    undoToast(`Rechnung ${r.fields.rechnungsnummer} als bezahlt markiert`, async () => {
      await LivingAppsService.updateRechnungenEntry(r.record_id, { status: oldStatus });
      fetchAll();
    });
    fetchAll();
  }, [fetchAll]);

  // ─── Every hook goes ABOVE this line ───────────────────────────────────
  if (loading) return <DashboardSkeleton />;
  if (error) return <DashboardError error={error} onRetry={fetchAll} />;
  // ─── Below this line: plain derivations only ───────────────────────────

  // Context line
  const offeneNamen = namen(offeneAuftraege.map(a => {
    const enr = enrichedAuftraege.find(e => e.record_id === a.record_id);
    return enr?.kundeName ?? a.fields.auftragsnummer ?? '';
  }));
  const contextLine = offeneAuftraege.length > 0
    ? `${offeneNamen} ${offeneAuftraege.length === 1 ? 'hat' : 'haben'} offene Aufträge.`
    : inBearbeitung.length > 0
    ? `${inBearbeitung.length} ${inBearbeitung.length === 1 ? 'Auftrag' : 'Aufträge'} in Bearbeitung.`
    : 'Aktuell keine offenen Aufträge — alles erledigt!';

  const heroRechnung = ueberfaelligeRechnungen[0];
  const heroKundenName = heroRechnung?.kundeName ?? heroRechnung?.fields.rechnungsnummer ?? '';

  return (
    <>
      {/* Page header */}
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{gruss(clock)}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{contextLine}</p>
        </div>
        <button
          onClick={() => { setAuftragDefaults(undefined); setEditingAuftrag(undefined); setAuftragDialogOpen(true); }}
          className="flex items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
        >
          <IconPlus size={16} className="shrink-0" />
          Neuer Auftrag
        </button>
      </div>

      <DashboardGrid
        variant="wide"
        hero={ueberfaelligeRechnungen.length > 0 && (
          <HeroBanner
            icon={<IconAlertTriangle size={18} />}
            action={{ label: 'Als bezahlt markieren', onClick: () => void markBezahlt(ueberfaelligeRechnungen[0]) }}
          >
            <b>{heroKundenName}</b>
            {ueberfaelligeRechnungen.length > 1
              ? ` und ${ueberfaelligeRechnungen.length - 1} weitere Rechnungen sind überfällig`
              : ' hat eine überfällige Rechnung'}
            {heroRechnung?.fields.faelligkeitsdatum
              ? ` — fällig seit ${formatDate(heroRechnung.fields.faelligkeitsdatum)}`
              : ''}.
          </HeroBanner>
        )}
        kpis={
          <StatStrip>
            <StatStripItem
              title="Offen"
              value={offeneAuftraege.length}
              icon={<IconTool size={16} className="shrink-0" />}
              tone={offeneAuftraege.length > 0 ? 'warning' : 'default'}
              onClick={() => setAuftragFilter(f => f === 'offen' ? null : 'offen')}
              active={auftragFilter === 'offen'}
            />
            <StatStripItem
              title="In Bearbeitung"
              value={inBearbeitung.length}
              icon={<IconTool size={16} className="shrink-0" />}
              tone={inBearbeitung.length > 0 ? 'primary' : 'default'}
              onClick={() => setAuftragFilter(f => f === 'in_bearbeitung' ? null : 'in_bearbeitung')}
              active={auftragFilter === 'in_bearbeitung'}
            />
            <StatStripItem
              title="Überfällige Rechnungen"
              value={ueberfaelligeRechnungen.length}
              icon={<IconFileInvoice size={16} className="shrink-0" />}
              tone={ueberfaelligeRechnungen.length > 0 ? 'destructive' : 'default'}
            />
            <StatStripItem
              title="Offene Rechnungen"
              value={offeneRechnungen.length}
              icon={<IconFileInvoice size={16} className="shrink-0" />}
              tone={offeneRechnungen.length > 0 ? 'warning' : 'default'}
            />
          </StatStrip>
        }
        primary={
          auftraege.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-4 rounded-xl border border-dashed border-border bg-card p-12 text-center">
              <IconTool size={48} className="text-muted-foreground" stroke={1.5} />
              <div>
                <p className="font-medium">Noch keine Aufträge</p>
                <p className="mt-1 text-sm text-muted-foreground">Lege den ersten Werkstattauftrag an.</p>
              </div>
              <button
                onClick={() => { setAuftragDefaults(undefined); setEditingAuftrag(undefined); setAuftragDialogOpen(true); }}
                className="flex items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground"
              >
                <IconPlus size={16} className="shrink-0" />
                Ersten Auftrag anlegen
              </button>
            </div>
          ) : (
            <KanbanWidget
              cards={auftragFilter ? filteredCards : kanbanCards}
              columns={AUFTRAG_COLUMNS}
              defaultCollapsed={['storniert']}
              onCardClick={card => {
                const rid = card.id.split(':')[1];
                const rec = auftraege.find(a => a.record_id === rid);
                if (rec) overlay.replace({ type: 'auftrag', record: rec });
              }}
              onCardMove={moveCard}
              onAddCard={column => {
                setAuftragDefaults({ status: column });
                setEditingAuftrag(undefined);
                setAuftragDialogOpen(true);
              }}
            />
          )
        }
        aside={
          <>
            <WorkList
              title="Überfällige & offene Rechnungen"
              items={[...ueberfaelligeRechnungen, ...offeneRechnungen.filter(r => !ueberfaelligeRechnungen.find(u => u.record_id === r.record_id))]
                .slice(0, 8)
                .map(r => ({
                  id: r.record_id,
                  title: r.kundeName ?? r.fields.rechnungsnummer ?? 'Rechnung',
                  secondLine: (
                    <>
                      <span className={`font-medium ${lookupKey(r.fields.status) === 'ueberfaellig' ? 'text-destructive' : 'text-warning'}`}>
                        {r.fields.status?.label ?? 'Offen'}
                      </span>
                      {r.fields.faelligkeitsdatum && (
                        <span className="text-muted-foreground"> · Fällig {formatDate(r.fields.faelligkeitsdatum)}</span>
                      )}
                      {r.fields.bruttobetrag != null && (
                        <span className="text-muted-foreground"> · {formatCurrency(r.fields.bruttobetrag)}</span>
                      )}
                    </>
                  ),
                  action: lookupKey(r.fields.status) !== 'bezahlt'
                    ? { label: '✓ Bezahlt', onClick: () => void markBezahlt(r) }
                    : undefined,
                }))}
              onItemClick={id => {
                const rec = rechnungen.find(r => r.record_id === id);
                if (rec) overlay.replace({ type: 'rechnung', record: rec });
              }}
              empty={{
                text: 'Alle Rechnungen bezahlt — kein offener Betrag.',
                action: {
                  label: 'Neue Rechnung',
                  onClick: () => { setRechnungDefaults(undefined); setEditingRechnung(undefined); setRechnungDialogOpen(true); },
                },
              }}
            />
            <WorkList
              title="Heutige & bevorstehende Aufträge"
              items={auftraege
                .filter(a => {
                  const t = a.fields.geplanter_termin;
                  if (!t) return false;
                  const day = t.slice(0, 10);
                  return day >= today && lookupKey(a.fields.status) !== 'abgeschlossen' && lookupKey(a.fields.status) !== 'storniert';
                })
                .sort((a, b) => (a.fields.geplanter_termin ?? '').localeCompare(b.fields.geplanter_termin ?? ''))
                .slice(0, 6)
                .map(a => {
                  const enr = enrichedAuftraege.find(e => e.record_id === a.record_id);
                  return {
                    id: a.record_id,
                    title: enr?.kundeName ?? a.fields.auftragsnummer ?? 'Auftrag',
                    secondLine: (
                      <>
                        <span className="font-medium text-primary">{a.fields.status?.label ?? ''}</span>
                        {a.fields.geplanter_termin && (
                          <span className="text-muted-foreground"> · {formatDate(a.fields.geplanter_termin)}</span>
                        )}
                        {enr?.fahrzeugName && (
                          <span className="text-muted-foreground"> · {enr.fahrzeugName}</span>
                        )}
                      </>
                    ),
                    action: (() => {
                      const status = lookupKey(a.fields.status);
                      if (status === 'offen') return { label: '→ Starten', onClick: () => void advanceAuftrag(a) };
                      if (status === 'in_bearbeitung') return { label: '✓ Fertig', onClick: () => void advanceAuftrag(a) };
                      return undefined;
                    })(),
                  };
                })}
              onItemClick={id => {
                const rec = auftraege.find(a => a.record_id === id);
                if (rec) overlay.replace({ type: 'auftrag', record: rec });
              }}
              empty={{
                text: 'Keine geplanten Termine — neuen Auftrag anlegen.',
                action: {
                  label: 'Neuer Auftrag',
                  onClick: () => { setAuftragDefaults(undefined); setEditingAuftrag(undefined); setAuftragDialogOpen(true); },
                },
              }}
            />
          </>
        }
      />

      {/* Record Overlays */}
      <RecordOverlayHost
        overlay={overlay}
        render={top => {
          if (top.type === 'auftrag') {
            return (
              <>
                <RecordHeader
                  title={top.record.fields.auftragsnummer ?? 'Auftrag'}
                  subtitle={[
                    top.record.fields.status?.label,
                    enrichedAuftraege.find(e => e.record_id === top.record.record_id)?.kundeName,
                  ].filter(Boolean).join(' · ')}
                  badges={
                    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${
                      lookupKey(top.record.fields.status) === 'abgeschlossen' ? 'bg-success/15 text-success' :
                      lookupKey(top.record.fields.status) === 'in_bearbeitung' ? 'bg-primary/15 text-primary' :
                      lookupKey(top.record.fields.status) === 'storniert' ? 'bg-muted text-muted-foreground' :
                      'bg-warning/15 text-warning'
                    }`}>
                      {top.record.fields.status?.label ?? 'Offen'}
                    </span>
                  }
                />
                <AuftraegeDetails
                  record={top.record}
                  kundenList={kunden}
                  onOpenKunden={r => overlay.push({ type: 'kunde', record: r })}
                  fahrzeugeList={fahrzeuge}
                  onOpenFahrzeuge={r => overlay.push({ type: 'fahrzeug', record: r })}
                  rechnungenList={rechnungen}
                  onOpenRechnungen={r => overlay.push({ type: 'rechnung', record: r })}
                  onAddRechnungen={() => {
                    setRechnungDefaults({ auftrag: top.record.record_id, kunde: extractRecordId(top.record.fields.kunde) ?? undefined });
                    setEditingRechnung(undefined);
                    setRechnungDialogOpen(true);
                  }}
                />
              </>
            );
          }
          if (top.type === 'rechnung') {
            return (
              <>
                <RecordHeader
                  title={top.record.fields.rechnungsnummer ?? 'Rechnung'}
                  subtitle={[
                    top.record.fields.status?.label,
                    enrichedRechnungen.find(e => e.record_id === top.record.record_id)?.kundeName,
                  ].filter(Boolean).join(' · ')}
                />
                <RechnungenDetails
                  record={top.record}
                  kundenList={kunden}
                  onOpenKunden={r => overlay.push({ type: 'kunde', record: r })}
                  auftraegeList={auftraege}
                  onOpenAuftraege={r => overlay.push({ type: 'auftrag', record: r })}
                  rechnungsPdfErstellenList={rechnungsPdfErstellen}
                  onOpenRechnungsPdfErstellen={r => overlay.push({ type: 'pdferstellen', record: r })}
                  onAddRechnungsPdfErstellen={() => {
                    setPdfDefaults({ rechnung: top.record.record_id });
                    setEditingPdf(undefined);
                    setPdfDialogOpen(true);
                  }}
                />
              </>
            );
          }
          if (top.type === 'fahrzeug') {
            return (
              <>
                <RecordHeader
                  title={top.record.fields.kennzeichen ?? 'Fahrzeug'}
                  subtitle={[top.record.fields.marke, top.record.fields.modell, top.record.fields.baujahr?.toString()].filter(Boolean).join(' · ')}
                  badges={
                    <span className="flex items-center gap-1 text-xs text-muted-foreground">
                      <IconCar size={14} className="shrink-0" />
                      {top.record.fields.kilometerstand != null ? `${top.record.fields.kilometerstand.toLocaleString('de-DE')} km` : ''}
                    </span>
                  }
                />
                <FahrzeugeDetails
                  record={top.record}
                  kundenList={kunden}
                  onOpenKunden={r => overlay.push({ type: 'kunde', record: r })}
                  auftraegeList={auftraege}
                  onOpenAuftraege={r => overlay.push({ type: 'auftrag', record: r })}
                  onAddAuftraege={() => {
                    setAuftragDefaults({ fahrzeug: top.record.record_id });
                    setEditingAuftrag(undefined);
                    setAuftragDialogOpen(true);
                  }}
                  jahresinspektionPlanenList={jahresinspektionPlanen}
                  onOpenJahresinspektionPlanen={r => overlay.push({ type: 'inspektion', record: r })}
                  onAddJahresinspektionPlanen={() => {
                    setInspektionDefaults({ fahrzeug: top.record.record_id });
                    setEditingInspektion(undefined);
                    setInspektionDialogOpen(true);
                  }}
                />
              </>
            );
          }
          if (top.type === 'kunde') {
            return (
              <>
                <RecordHeader
                  title={[top.record.fields.vorname, top.record.fields.nachname].filter(Boolean).join(' ')}
                  subtitle={[top.record.fields.email, top.record.fields.telefon].filter(Boolean).join(' · ')}
                />
                <KundenDetails
                  record={top.record}
                  fahrzeugeList={fahrzeuge}
                  onOpenFahrzeuge={r => overlay.push({ type: 'fahrzeug', record: r })}
                  onAddFahrzeuge={() => { setEditingFahrzeug(undefined); setFahrzeugDialogOpen(true); }}
                  auftraegeList={auftraege}
                  onOpenAuftraege={r => overlay.push({ type: 'auftrag', record: r })}
                  onAddAuftraege={() => {
                    setAuftragDefaults({ kunde: top.record.record_id });
                    setEditingAuftrag(undefined);
                    setAuftragDialogOpen(true);
                  }}
                  rechnungenList={rechnungen}
                  onOpenRechnungen={r => overlay.push({ type: 'rechnung', record: r })}
                  onAddRechnungen={() => {
                    setRechnungDefaults({ kunde: top.record.record_id });
                    setEditingRechnung(undefined);
                    setRechnungDialogOpen(true);
                  }}
                />
              </>
            );
          }
          if (top.type === 'inspektion') {
            return (
              <>
                <RecordHeader
                  title="Jahresinspektion"
                  subtitle={enrichedJahresinspektionPlanen.find(e => e.record_id === top.record.record_id)?.fahrzeugName ?? ''}
                />
                <JahresinspektionPlanenDetails
                  record={top.record}
                  fahrzeugeList={fahrzeuge}
                  onOpenFahrzeuge={r => overlay.push({ type: 'fahrzeug', record: r })}
                />
              </>
            );
          }
          if (top.type === 'pdferstellen') {
            return (
              <>
                <RecordHeader
                  title="Rechnungs-PDF"
                  subtitle={enrichedRechnungsPdfErstellen.find(e => e.record_id === top.record.record_id)?.rechnungName ?? ''}
                />
                <RechnungsPdfErstellenDetails
                  record={top.record}
                  rechnungenList={rechnungen}
                  onOpenRechnungen={r => overlay.push({ type: 'rechnung', record: r })}
                />
              </>
            );
          }
          return null;
        }}
        footer={top => {
          if (top.type === 'auftrag') {
            const status = lookupKey(top.record.fields.status);
            if (status === 'offen') return { label: '→ In Bearbeitung setzen', onClick: () => void advanceAuftrag(top.record) };
            if (status === 'in_bearbeitung') return { label: '✓ Als abgeschlossen markieren', onClick: () => void advanceAuftrag(top.record) };
          }
          if (top.type === 'rechnung') {
            const status = lookupKey(top.record.fields.status);
            if (status === 'offen' || status === 'ueberfaellig') {
              return { label: '✓ Als bezahlt markieren', onClick: () => void markBezahlt(top.record) };
            }
          }
          return undefined;
        }}
        onEdit={top => {
          if (top.type === 'auftrag') { setEditingAuftrag(top.record); setAuftragDefaults(undefined); setAuftragDialogOpen(true); overlay.close(); }
          if (top.type === 'rechnung') { setEditingRechnung(top.record); setRechnungDefaults(undefined); setRechnungDialogOpen(true); overlay.close(); }
          if (top.type === 'fahrzeug') { setEditingFahrzeug(top.record); setFahrzeugDialogOpen(true); overlay.close(); }
          if (top.type === 'kunde') { setEditingKunde(top.record); setKundeDialogOpen(true); overlay.close(); }
          if (top.type === 'inspektion') { setEditingInspektion(top.record); setInspektionDefaults(undefined); setInspektionDialogOpen(true); overlay.close(); }
          if (top.type === 'pdferstellen') { setEditingPdf(top.record); setPdfDefaults(undefined); setPdfDialogOpen(true); overlay.close(); }
        }}
      />

      {/* Dialogs */}
      <AuftraegeDialog
        open={auftragDialogOpen}
        onClose={() => { setAuftragDialogOpen(false); setEditingAuftrag(undefined); setAuftragDefaults(undefined); }}
        onSubmit={async (fields) => {
          if (editingAuftrag) {
            await LivingAppsService.updateAuftraegeEntry(editingAuftrag.record_id, fields);
          } else {
            await LivingAppsService.createAuftraegeEntry(fields);
          }
          fetchAll();
        }}
        defaultValues={editingAuftrag ? editingAuftrag.fields as AuftraegeDialogDefaults : auftragDefaults}
        recordId={editingAuftrag?.record_id}
        kundenList={kunden}
        fahrzeugeList={fahrzeuge}
        enablePhotoScan={AI_PHOTO_SCAN['Auftraege']}
      />

      <RechnungenDialog
        open={rechnungDialogOpen}
        onClose={() => { setRechnungDialogOpen(false); setEditingRechnung(undefined); setRechnungDefaults(undefined); }}
        onSubmit={async (fields) => {
          if (editingRechnung) {
            await LivingAppsService.updateRechnungenEntry(editingRechnung.record_id, fields);
          } else {
            await LivingAppsService.createRechnungenEntry(fields);
          }
          fetchAll();
        }}
        defaultValues={editingRechnung ? editingRechnung.fields as RechnungenDialogDefaults : rechnungDefaults}
        recordId={editingRechnung?.record_id}
        kundenList={kunden}
        auftraegeList={auftraege}
        enablePhotoScan={AI_PHOTO_SCAN['Rechnungen']}
      />

      <FahrzeugeDialog
        open={fahrzeugDialogOpen}
        onClose={() => { setFahrzeugDialogOpen(false); setEditingFahrzeug(undefined); }}
        onSubmit={async (fields) => {
          if (editingFahrzeug) {
            await LivingAppsService.updateFahrzeugeEntry(editingFahrzeug.record_id, fields);
          } else {
            await LivingAppsService.createFahrzeugeEntry(fields);
          }
          fetchAll();
        }}
        defaultValues={editingFahrzeug?.fields}
        recordId={editingFahrzeug?.record_id}
        kundenList={kunden}
        enablePhotoScan={AI_PHOTO_SCAN['Fahrzeuge']}
      />

      <KundenDialog
        open={kundeDialogOpen}
        onClose={() => { setKundeDialogOpen(false); setEditingKunde(undefined); }}
        onSubmit={async (fields) => {
          if (editingKunde) {
            await LivingAppsService.updateKundenEntry(editingKunde.record_id, fields);
          } else {
            await LivingAppsService.createKundenEntry(fields);
          }
          fetchAll();
        }}
        defaultValues={editingKunde?.fields}
        recordId={editingKunde?.record_id}
        enablePhotoScan={AI_PHOTO_SCAN['Kunden']}
      />

      <JahresinspektionPlanenDialog
        open={inspektionDialogOpen}
        onClose={() => { setInspektionDialogOpen(false); setEditingInspektion(undefined); setInspektionDefaults(undefined); }}
        onSubmit={async (fields) => {
          if (editingInspektion) {
            await LivingAppsService.updateJahresinspektionPlanenEntry(editingInspektion.record_id, fields);
          } else {
            await LivingAppsService.createJahresinspektionPlanenEntry(fields);
          }
          fetchAll();
        }}
        defaultValues={editingInspektion ? editingInspektion.fields as JahresinspektionPlanenDialogDefaults : inspektionDefaults}
        recordId={editingInspektion?.record_id}
        fahrzeugeList={fahrzeuge}
        enablePhotoScan={AI_PHOTO_SCAN['JahresinspektionPlanen']}
      />

      <RechnungsPdfErstellenDialog
        open={pdfDialogOpen}
        onClose={() => { setPdfDialogOpen(false); setEditingPdf(undefined); setPdfDefaults(undefined); }}
        onSubmit={async (fields) => {
          if (editingPdf) {
            await LivingAppsService.updateRechnungsPdfErstellenEntry(editingPdf.record_id, fields);
          } else {
            await LivingAppsService.createRechnungsPdfErstellenEntry(fields);
          }
          fetchAll();
        }}
        defaultValues={editingPdf ? editingPdf.fields as RechnungsPdfErstellenDialogDefaults : pdfDefaults}
        recordId={editingPdf?.record_id}
        rechnungenList={rechnungen}
        enablePhotoScan={AI_PHOTO_SCAN['RechnungsPdfErstellen']}
      />
    </>
  );
}
