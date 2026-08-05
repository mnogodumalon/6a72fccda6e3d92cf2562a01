import { useMemo, useState, useCallback } from 'react';
import { format } from 'date-fns';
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
import { useClock, gruss, namen, undoToast } from '@/lib/polish';
import {
  KanbanWidget,
  type KanbanCard,
  type KanbanColumn,
} from '@/components/widgets/KanbanWidget';
import {
  useRecordOverlayStack,
  RecordOverlayHost,
  RecordHeader,
  RecordAttachments,
} from '@/components/widgets/RecordView';
import { AuftraegeDetails } from '@/components/details/AuftraegeDetails';
import { RechnungenDetails } from '@/components/details/RechnungenDetails';
import { FahrzeugeDetails } from '@/components/details/FahrzeugeDetails';
import { KundenDetails } from '@/components/details/KundenDetails';
import { JahresinspektionPlanenDetails } from '@/components/details/JahresinspektionPlanenDetails';
import { RechnungsPdfErstellenDetails } from '@/components/details/RechnungsPdfErstellenDetails';
import { AuftraegeDialog, type AuftraegeDialogDefaults } from '@/components/dialogs/AuftraegeDialog';
import { RechnungenDialog, type RechnungenDialogDefaults } from '@/components/dialogs/RechnungenDialog';
import { RechnungsPdfErstellenDialog, type RechnungsPdfErstellenDialogDefaults } from '@/components/dialogs/RechnungsPdfErstellenDialog';
import { JahresinspektionPlanenDialog, type JahresinspektionPlanenDialogDefaults } from '@/components/dialogs/JahresinspektionPlanenDialog';
import { AI_PHOTO_SCAN } from '@/config/ai-features';
import { IconAlertCircle, IconFileInvoice, IconClipboardCheck, IconTool, IconCar, IconReceipt } from '@tabler/icons-react';
import { ChartWidget } from '@/components/widgets/ChartWidget';

// Overlay item union
type OverlayItem =
  | { type: 'auftrag'; id: string }
  | { type: 'rechnung'; id: string }
  | { type: 'fahrzeug'; id: string }
  | { type: 'kunde'; id: string }
  | { type: 'jahresinspektion'; id: string }
  | { type: 'pdf_erstellen'; id: string };

// Aufträge-Kanban columns from schema
const AUFTRAEGE_COLUMNS: KanbanColumn[] = (LOOKUP_OPTIONS['auftraege']?.['status'] ?? []).map(o => ({
  key: o.key,
  label: o.label,
}));

function auftraegeTone(status: string | undefined) {
  if (status === 'offen') return 'warning' as const;
  if (status === 'in_bearbeitung') return 'primary' as const;
  if (status === 'abgeschlossen') return 'success' as const;
  if (status === 'storniert') return 'default' as const;
  return 'default' as const;
}

export default function DashboardOverview() {
  const {
    kunden, fahrzeuge, auftraege, rechnungen, jahresinspektionPlanen, rechnungsPdfErstellen,
    kundenMap, fahrzeugeMap, auftraegeMap, rechnungenMap,
    loading, error, fetchAll,
    setAuftraege, setRechnungen,
  } = useDashboardData();

  const clock = useClock();

  const enrichedFahrzeuge = enrichFahrzeuge(fahrzeuge, { kundenMap });
  const enrichedAuftraege = enrichAuftraege(auftraege, { kundenMap, fahrzeugeMap });
  const enrichedRechnungen = enrichRechnungen(rechnungen, { kundenMap, auftraegeMap });
  const enrichedJahresinspektionPlanen = enrichJahresinspektionPlanen(jahresinspektionPlanen, { fahrzeugeMap });
  const enrichedRechnungsPdfErstellen = enrichRechnungsPdfErstellen(rechnungsPdfErstellen, { rechnungenMap });

  // Overlay stack
  const overlay = useRecordOverlayStack<OverlayItem>();

  // Dialog state
  const [auftragDialogOpen, setAuftragDialogOpen] = useState(false);
  const [auftragDefaults, setAuftragDefaults] = useState<AuftraegeDialogDefaults | undefined>(undefined);
  const [editingAuftrag, setEditingAuftrag] = useState<Auftraege | undefined>(undefined);

  const [rechnungDialogOpen, setRechnungDialogOpen] = useState(false);
  const [rechnungDefaults, setRechnungDefaults] = useState<RechnungenDialogDefaults | undefined>(undefined);
  const [editingRechnung, setEditingRechnung] = useState<Rechnungen | undefined>(undefined);

  const [pdfDialogOpen, setPdfDialogOpen] = useState(false);
  const [pdfDefaults, setPdfDefaults] = useState<RechnungsPdfErstellenDialogDefaults | undefined>(undefined);
  const [editingPdf, setEditingPdf] = useState<RechnungsPdfErstellen | undefined>(undefined);

  const [inspDialogOpen, setInspDialogOpen] = useState(false);
  const [inspDefaults, setInspDefaults] = useState<JahresinspektionPlanenDialogDefaults | undefined>(undefined);
  const [editingInsp, setEditingInsp] = useState<JahresinspektionPlanen | undefined>(undefined);

  // Derived data
  const today = format(clock, 'yyyy-MM-dd');

  const offeneAuftraege = useMemo(
    () => enrichedAuftraege.filter(a => lookupKey(a.fields.status) === 'offen' || lookupKey(a.fields.status) === 'in_bearbeitung'),
    [enrichedAuftraege],
  );

  const ueberfaelligeRechnungen = useMemo(
    () => enrichedRechnungen.filter(r => lookupKey(r.fields.status) === 'ueberfaellig'),
    [enrichedRechnungen],
  );

  const offeneRechnungen = useMemo(
    () => enrichedRechnungen.filter(r => lookupKey(r.fields.status) === 'offen'),
    [enrichedRechnungen],
  );

  const heutigeAuftraege = useMemo(
    () => enrichedAuftraege.filter(a => a.fields.geplanter_termin?.startsWith(today)),
    [enrichedAuftraege, today],
  );

  // Kanban cards
  const kanbanCards = useMemo<KanbanCard[]>(
    () =>
      enrichedAuftraege.map(a => {
        const status = lookupKey(a.fields.status) ?? AUFTRAEGE_COLUMNS[0]?.key ?? '';
        const kundeName = a.kundeName ?? '';
        const fahrzeugName = a.fahrzeugName ?? '';
        return {
          id: `auftrag:${a.record_id}`,
          column: status,
          title: a.fields.auftragsnummer ?? 'Auftrag',
          subtitle: [kundeName, fahrzeugName].filter(Boolean).join(' · ') || undefined,
          tone: auftraegeTone(status),
        };
      }),
    [enrichedAuftraege],
  );

  // Card move handler (optimistic)
  const moveCard = useCallback(async (cardId: string, newColumn: string) => {
    const rid = cardId.split(':')[1];
    if (!rid) return;
    const prev = auftraege.find(a => a.record_id === rid);
    if (!prev) return;
    const prevStatus = lookupKey(prev.fields.status);
    if (prevStatus === newColumn) return;
    const colLabel = AUFTRAEGE_COLUMNS.find(c => c.key === newColumn)?.label ?? newColumn;
    const prevLabel = AUFTRAEGE_COLUMNS.find(c => c.key === prevStatus)?.label ?? prevStatus ?? '';
    // Optimistic update
    setAuftraege(old =>
      old.map(a =>
        a.record_id === rid
          ? { ...a, fields: { ...a.fields, status: { key: newColumn, label: colLabel } } }
          : a,
      ),
    );
    try {
      await LivingAppsService.updateAuftraegeEntry(rid, { status: newColumn });
      undoToast(`Status: ${colLabel}`, async () => {
        setAuftraege(old =>
          old.map(a =>
            a.record_id === rid
              ? { ...a, fields: { ...a.fields, status: { key: prevStatus ?? '', label: prevLabel } } }
              : a,
          ),
        );
        await LivingAppsService.updateAuftraegeEntry(rid, { status: prevStatus ?? '' });
      });
    } catch {
      fetchAll();
    }
  }, [auftraege, setAuftraege, fetchAll]);

  // Advance rechnung status to bezahlt (hero action)
  const markRechnungBezahlt = useCallback(async (rechnung: EnrichedRechnungen) => {
    const prev = lookupKey(rechnung.fields.status);
    setRechnungen(old =>
      old.map(r =>
        r.record_id === rechnung.record_id
          ? { ...r, fields: { ...r.fields, status: { key: 'bezahlt', label: 'Bezahlt' } } }
          : r,
      ),
    );
    try {
      await LivingAppsService.updateRechnungenEntry(rechnung.record_id, { status: 'bezahlt' });
      undoToast(`${rechnung.fields.rechnungsnummer} als bezahlt markiert`, async () => {
        setRechnungen(old =>
          old.map(r =>
            r.record_id === rechnung.record_id
              ? { ...r, fields: { ...r.fields, status: { key: prev ?? 'ueberfaellig', label: prev === 'offen' ? 'Offen' : 'Überfällig' } } }
              : r,
          ),
        );
        await LivingAppsService.updateRechnungenEntry(rechnung.record_id, { status: prev ?? 'ueberfaellig' });
      });
    } catch {
      fetchAll();
    }
  }, [setRechnungen, fetchAll]);

  // Context line
  const contextLine = useMemo(() => {
    if (heutigeAuftraege.length > 0) {
      const names = heutigeAuftraege
        .map(a => (a as EnrichedAuftraege).kundeName ?? a.fields.auftragsnummer ?? '')
        .filter(Boolean);
      return `Heute ${heutigeAuftraege.length} Auftrag${heutigeAuftraege.length !== 1 ? 'räge' : ''} — ${namen(names)}`;
    }
    if (offeneAuftraege.length > 0) {
      return `${offeneAuftraege.length} offene Aufträge in der Werkstatt`;
    }
    return 'Alle Aufträge abgeschlossen — alles im grünen Bereich';
  }, [heutigeAuftraege, offeneAuftraege]);

  // ─── All hooks above this line ───────────────────────────────────────────
  if (loading) return <DashboardSkeleton />;
  if (error) return <DashboardError error={error} onRetry={fetchAll} />;
  // ─── Plain derivations only below ────────────────────────────────────────

  const erstesUeberfaellig = ueberfaelligeRechnungen[0];
  const abgeschlosseneAuftraege = auftraege.filter(a => lookupKey(a.fields.status) === 'abgeschlossen').length;

  return (
    <>
      {/* Page header */}
      <div className="flex items-start justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{gruss(clock)}</h1>
          <p className="text-muted-foreground mt-1">{contextLine}</p>
        </div>
        <button
          onClick={() => { setAuftragDefaults(undefined); setEditingAuftrag(undefined); setAuftragDialogOpen(true); }}
          className="shrink-0 inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 transition-colors"
        >
          <IconTool size={16} className="shrink-0" />
          Neuer Auftrag
        </button>
      </div>

      <DashboardGrid
        variant="wide"
        hero={
          ueberfaelligeRechnungen.length > 0 && erstesUeberfaellig ? (
            <HeroBanner
              icon={<IconAlertCircle size={18} />}
              action={{
                label: 'Als bezahlt markieren',
                onClick: () => void markRechnungBezahlt(erstesUeberfaellig),
              }}
            >
              <b>{namen(ueberfaelligeRechnungen.map(r => r.kundeName ?? r.fields.rechnungsnummer ?? ''))}</b>
              {' '}— {ueberfaelligeRechnungen.length === 1 ? 'Rechnung überfällig' : `${ueberfaelligeRechnungen.length} Rechnungen überfällig`}
              {erstesUeberfaellig.fields.faelligkeitsdatum ? `, fällig seit ${formatDate(erstesUeberfaellig.fields.faelligkeitsdatum)}` : ''}.
            </HeroBanner>
          ) : undefined
        }
        kpis={
          <StatStrip>
            <StatStripItem
              title="Offen"
              value={auftraege.filter(a => lookupKey(a.fields.status) === 'offen').length}
              icon={<IconClipboardCheck size={16} className="shrink-0" />}
              tone={auftraege.filter(a => lookupKey(a.fields.status) === 'offen').length > 5 ? 'warning' : 'default'}
            />
            <StatStripItem
              title="In Bearbeitung"
              value={auftraege.filter(a => lookupKey(a.fields.status) === 'in_bearbeitung').length}
              icon={<IconTool size={16} className="shrink-0" />}
              tone="primary"
            />
            <StatStripItem
              title="Abgeschlossen"
              value={abgeschlosseneAuftraege}
              icon={<IconClipboardCheck size={16} className="shrink-0" />}
              tone="success"
            />
            <StatStripItem
              title="Offene Rechnungen"
              value={offeneRechnungen.length + ueberfaelligeRechnungen.length}
              icon={<IconFileInvoice size={16} className="shrink-0" />}
              tone={ueberfaelligeRechnungen.length > 0 ? 'destructive' : offeneRechnungen.length > 0 ? 'warning' : 'default'}
            />
          </StatStrip>
        }
        primary={
          <KanbanWidget
            cards={kanbanCards}
            columns={AUFTRAEGE_COLUMNS}
            defaultCollapsed={['storniert']}
            onCardClick={card => overlay.replace({ type: 'auftrag', id: card.id.split(':')[1] ?? '' })}
            onCardMove={moveCard}
            onAddCard={column => {
              setAuftragDefaults({ status: column });
              setEditingAuftrag(undefined);
              setAuftragDialogOpen(true);
            }}
          />
        }
        aside={
          <>
            <WorkList
              title="Offene & überfällige Rechnungen"
              items={[...ueberfaelligeRechnungen, ...offeneRechnungen].slice(0, 8).map(r => ({
                id: r.record_id,
                title: r.fields.rechnungsnummer ?? 'Rechnung',
                secondLine: (
                  <>
                    <span className={r.fields.status?.key === 'ueberfaellig' ? 'font-medium text-destructive' : 'text-muted-foreground'}>
                      {r.fields.status?.label ?? '—'}
                    </span>
                    {r.fields.bruttobetrag != null && (
                      <span className="text-muted-foreground"> · {formatCurrency(r.fields.bruttobetrag)}</span>
                    )}
                    {r.fields.faelligkeitsdatum && (
                      <span className="text-muted-foreground"> · fällig {formatDate(r.fields.faelligkeitsdatum)}</span>
                    )}
                  </>
                ),
                action: r.fields.status?.key !== 'bezahlt' ? {
                  label: '✓ Bezahlt',
                  onClick: () => void markRechnungBezahlt(r),
                } : undefined,
              }))}
              onItemClick={id => overlay.replace({ type: 'rechnung', id })}
              empty={{
                text: 'Keine offenen Rechnungen — alles beglichen',
                action: {
                  label: 'Neue Rechnung',
                  onClick: () => { setRechnungDefaults(undefined); setEditingRechnung(undefined); setRechnungDialogOpen(true); },
                },
              }}
            />
            <ChartWidget
              title="Rechnungen nach Status"
              rows={rechnungen.map(r => ({ id: `rechnung:${r.record_id}`, data: r }))}
              dimension={{ kind: 'category', accessor: r => r.data.fields.status }}
              measure={{ aggregate: 'sum', label: 'Brutto', value: r => r.data.fields.bruttobetrag ?? null, format: 'currency' }}
            />
          </>
        }
      />

      {/* RecordOverlayHost — ONE shell for all entity types */}
      <RecordOverlayHost
        overlay={overlay}
        render={top => {
          if (top.type === 'auftrag') {
            const rec = auftraege.find(a => a.record_id === top.id);
            if (!rec) return null;
            return (
              <>
                <RecordHeader
                  title={rec.fields.auftragsnummer ?? 'Auftrag'}
                  subtitle={rec.fields.status?.label}
                  badges={
                    <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${
                      rec.fields.status?.key === 'offen' ? 'bg-warning/10 text-warning' :
                      rec.fields.status?.key === 'in_bearbeitung' ? 'bg-primary/10 text-primary' :
                      rec.fields.status?.key === 'abgeschlossen' ? 'bg-success/10 text-success' :
                      'bg-muted text-muted-foreground'
                    }`}>
                      {rec.fields.status?.label}
                    </span>
                  }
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
                    setRechnungDefaults({ auftrag: rec.record_id });
                    setEditingRechnung(undefined);
                    setRechnungDialogOpen(true);
                  }}
                />
              </>
            );
          }
          if (top.type === 'rechnung') {
            const rec = rechnungen.find(r => r.record_id === top.id);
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
                  onOpenRechnungsPdfErstellen={p => overlay.push({ type: 'pdf_erstellen', id: p.record_id })}
                  onAddRechnungsPdfErstellen={() => {
                    setPdfDefaults({ rechnung: rec.record_id });
                    setEditingPdf(undefined);
                    setPdfDialogOpen(true);
                  }}
                />
              </>
            );
          }
          if (top.type === 'fahrzeug') {
            const rec = fahrzeuge.find(f => f.record_id === top.id);
            if (!rec) return null;
            return (
              <>
                <RecordHeader
                  title={rec.fields.kennzeichen ?? 'Fahrzeug'}
                  subtitle={[rec.fields.marke, rec.fields.modell].filter(Boolean).join(' ')}
                />
                <FahrzeugeDetails
                  record={rec}
                  kundenList={kunden}
                  onOpenKunden={k => overlay.push({ type: 'kunde', id: k.record_id })}
                  auftraegeList={auftraege}
                  onOpenAuftraege={a => overlay.push({ type: 'auftrag', id: a.record_id })}
                  onAddAuftraege={() => {
                    setAuftragDefaults({ fahrzeug: rec.record_id });
                    setEditingAuftrag(undefined);
                    setAuftragDialogOpen(true);
                  }}
                  jahresinspektionPlanenList={jahresinspektionPlanen}
                  onOpenJahresinspektionPlanen={j => overlay.push({ type: 'jahresinspektion', id: j.record_id })}
                  onAddJahresinspektionPlanen={() => {
                    setInspDefaults({ fahrzeug: rec.record_id });
                    setEditingInsp(undefined);
                    setInspDialogOpen(true);
                  }}
                />
              </>
            );
          }
          if (top.type === 'kunde') {
            const rec = kunden.find(k => k.record_id === top.id);
            if (!rec) return null;
            return (
              <>
                <RecordHeader
                  title={[rec.fields.vorname, rec.fields.nachname].filter(Boolean).join(' ') || 'Kunde'}
                  subtitle={rec.fields.email}
                />
                <KundenDetails
                  record={rec}
                  fahrzeugeList={fahrzeuge}
                  onOpenFahrzeuge={f => overlay.push({ type: 'fahrzeug', id: f.record_id })}
                  onAddFahrzeuge={() => overlay.close()}
                  auftraegeList={auftraege}
                  onOpenAuftraege={a => overlay.push({ type: 'auftrag', id: a.record_id })}
                  onAddAuftraege={() => {
                    setAuftragDefaults({ kunde: rec.record_id });
                    setEditingAuftrag(undefined);
                    setAuftragDialogOpen(true);
                  }}
                  rechnungenList={rechnungen}
                  onOpenRechnungen={r => overlay.push({ type: 'rechnung', id: r.record_id })}
                  onAddRechnungen={() => {
                    setRechnungDefaults({ kunde: rec.record_id });
                    setEditingRechnung(undefined);
                    setRechnungDialogOpen(true);
                  }}
                />
              </>
            );
          }
          if (top.type === 'jahresinspektion') {
            const rec = jahresinspektionPlanen.find(j => j.record_id === top.id);
            if (!rec) return null;
            return (
              <>
                <RecordHeader
                  title="Jahresinspektion"
                  subtitle={rec.fields.wunschtermin ? formatDate(rec.fields.wunschtermin) : undefined}
                />
                <JahresinspektionPlanenDetails
                  record={rec}
                  fahrzeugeList={fahrzeuge}
                  onOpenFahrzeuge={f => overlay.push({ type: 'fahrzeug', id: f.record_id })}
                />
              </>
            );
          }
          if (top.type === 'pdf_erstellen') {
            const rec = rechnungsPdfErstellen.find(p => p.record_id === top.id);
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
        footer={top => {
          if (top.type === 'auftrag') {
            const rec = auftraege.find(a => a.record_id === top.id);
            if (!rec) return undefined;
            const status = lookupKey(rec.fields.status);
            if (status === 'offen') {
              return {
                label: 'In Bearbeitung setzen',
                onClick: async () => {
                  const prev = { key: 'offen', label: 'Offen' };
                  setAuftraege(old => old.map(a => a.record_id === rec.record_id ? { ...a, fields: { ...a.fields, status: { key: 'in_bearbeitung', label: 'In Bearbeitung' } } } : a));
                  try {
                    await LivingAppsService.updateAuftraegeEntry(rec.record_id, { status: 'in_bearbeitung' });
                    undoToast('In Bearbeitung', async () => {
                      setAuftraege(old => old.map(a => a.record_id === rec.record_id ? { ...a, fields: { ...a.fields, status: prev } } : a));
                      await LivingAppsService.updateAuftraegeEntry(rec.record_id, { status: 'offen' });
                    });
                  } catch { fetchAll(); }
                },
              };
            }
            if (status === 'in_bearbeitung') {
              return {
                label: 'Als abgeschlossen markieren',
                onClick: async () => {
                  const prev = { key: 'in_bearbeitung', label: 'In Bearbeitung' };
                  setAuftraege(old => old.map(a => a.record_id === rec.record_id ? { ...a, fields: { ...a.fields, status: { key: 'abgeschlossen', label: 'Abgeschlossen' } } } : a));
                  try {
                    await LivingAppsService.updateAuftraegeEntry(rec.record_id, { status: 'abgeschlossen' });
                    undoToast('Abgeschlossen', async () => {
                      setAuftraege(old => old.map(a => a.record_id === rec.record_id ? { ...a, fields: { ...a.fields, status: prev } } : a));
                      await LivingAppsService.updateAuftraegeEntry(rec.record_id, { status: 'in_bearbeitung' });
                    });
                  } catch { fetchAll(); }
                },
              };
            }
          }
          if (top.type === 'rechnung') {
            const rec = rechnungen.find(r => r.record_id === top.id);
            if (!rec) return undefined;
            const status = lookupKey(rec.fields.status);
            if (status === 'offen' || status === 'ueberfaellig') {
              const enriched = enrichedRechnungen.find(r => r.record_id === top.id);
              if (!enriched) return undefined;
              return {
                label: '✓ Als bezahlt markieren',
                onClick: () => void markRechnungBezahlt(enriched),
              };
            }
            if (status === 'offen') {
              return {
                label: 'PDF erstellen',
                onClick: () => {
                  setPdfDefaults({ rechnung: rec.record_id });
                  setEditingPdf(undefined);
                  setPdfDialogOpen(true);
                },
              };
            }
          }
          return undefined;
        }}
        onEdit={top => {
          if (top.type === 'auftrag') {
            const rec = auftraege.find(a => a.record_id === top.id);
            if (rec) { setAuftragDefaults(rec.fields as AuftraegeDialogDefaults); setEditingAuftrag(rec); setAuftragDialogOpen(true); }
          }
          if (top.type === 'rechnung') {
            const rec = rechnungen.find(r => r.record_id === top.id);
            if (rec) { setRechnungDefaults(rec.fields as RechnungenDialogDefaults); setEditingRechnung(rec); setRechnungDialogOpen(true); }
          }
          if (top.type === 'pdf_erstellen') {
            const rec = rechnungsPdfErstellen.find(p => p.record_id === top.id);
            if (rec) { setPdfDefaults(rec.fields as RechnungsPdfErstellenDialogDefaults); setEditingPdf(rec); setPdfDialogOpen(true); }
          }
          if (top.type === 'jahresinspektion') {
            const rec = jahresinspektionPlanen.find(j => j.record_id === top.id);
            if (rec) { setInspDefaults(rec.fields as JahresinspektionPlanenDialogDefaults); setEditingInsp(rec); setInspDialogOpen(true); }
          }
        }}
      />

      {/* Dialogs */}
      <AuftraegeDialog
        open={auftragDialogOpen}
        onClose={() => setAuftragDialogOpen(false)}
        onSubmit={async fields => {
          if (editingAuftrag) {
            await LivingAppsService.updateAuftraegeEntry(editingAuftrag.record_id, fields);
          } else {
            await LivingAppsService.createAuftraegeEntry(fields);
          }
          fetchAll();
        }}
        defaultValues={auftragDefaults}
        recordId={editingAuftrag?.record_id}
        kundenList={kunden}
        fahrzeugeList={fahrzeuge}
        enablePhotoScan={AI_PHOTO_SCAN['Auftraege']}
      />

      <RechnungenDialog
        open={rechnungDialogOpen}
        onClose={() => setRechnungDialogOpen(false)}
        onSubmit={async fields => {
          if (editingRechnung) {
            await LivingAppsService.updateRechnungenEntry(editingRechnung.record_id, fields);
          } else {
            await LivingAppsService.createRechnungenEntry(fields);
          }
          fetchAll();
        }}
        defaultValues={rechnungDefaults}
        recordId={editingRechnung?.record_id}
        kundenList={kunden}
        auftraegeList={auftraege}
        enablePhotoScan={AI_PHOTO_SCAN['Rechnungen']}
      />

      <RechnungsPdfErstellenDialog
        open={pdfDialogOpen}
        onClose={() => setPdfDialogOpen(false)}
        onSubmit={async fields => {
          if (editingPdf) {
            await LivingAppsService.updateRechnungsPdfErstellenEntry(editingPdf.record_id, fields);
          } else {
            await LivingAppsService.createRechnungsPdfErstellenEntry(fields);
          }
          fetchAll();
        }}
        defaultValues={pdfDefaults}
        recordId={editingPdf?.record_id}
        rechnungenList={rechnungen}
        enablePhotoScan={AI_PHOTO_SCAN['RechnungsPdfErstellen']}
      />

      <JahresinspektionPlanenDialog
        open={inspDialogOpen}
        onClose={() => setInspDialogOpen(false)}
        onSubmit={async fields => {
          if (editingInsp) {
            await LivingAppsService.updateJahresinspektionPlanenEntry(editingInsp.record_id, fields);
          } else {
            await LivingAppsService.createJahresinspektionPlanenEntry(fields);
          }
          fetchAll();
        }}
        defaultValues={inspDefaults}
        recordId={editingInsp?.record_id}
        fahrzeugeList={fahrzeuge}
        enablePhotoScan={AI_PHOTO_SCAN['JahresinspektionPlanen']}
      />
    </>
  );
}
