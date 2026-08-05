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
import { KanbanWidget, type KanbanCard, type KanbanColumn } from '@/components/widgets/KanbanWidget';
import {
  RecordOverlayHost,
  RecordHeader,
  useRecordOverlayStack,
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
import { AI_PHOTO_SCAN, AI_PHOTO_LOCATION } from '@/config/ai-features';
import { useClock, gruss, namen, undoToast } from '@/lib/polish';
import { format } from 'date-fns';
import { IconAlertTriangle, IconClipboardList, IconClock, IconCircleCheck, IconPlus, IconCurrencyEuro, IconCalendarStats } from '@tabler/icons-react';

type OverlayItem =
  | { type: 'auftrag'; record: EnrichedAuftraege }
  | { type: 'rechnung'; record: EnrichedRechnungen }
  | { type: 'fahrzeug'; record: Fahrzeuge }
  | { type: 'kunde'; record: Kunden }
  | { type: 'inspektion'; record: JahresinspektionPlanen }
  | { type: 'pdferstellen'; record: RechnungsPdfErstellen };

const AUFTRAG_COLUMNS: KanbanColumn[] = (LOOKUP_OPTIONS['auftraege']?.['status'] ?? []).map(o => ({
  key: o.key,
  label: o.label,
}));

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
  const [auftragEditRecord, setAuftragEditRecord] = useState<EnrichedAuftraege | undefined>(undefined);
  const [rechnungDialogOpen, setRechnungDialogOpen] = useState(false);
  const [rechnungDefaults, setRechnungDefaults] = useState<RechnungenDialogDefaults | undefined>(undefined);
  const [rechnungEditRecord, setRechnungEditRecord] = useState<EnrichedRechnungen | undefined>(undefined);
  const [pdfDialogOpen, setPdfDialogOpen] = useState(false);
  const [pdfDefaults, setPdfDefaults] = useState<RechnungsPdfErstellenDialogDefaults | undefined>(undefined);
  const [statusFilter, setStatusFilter] = useState<string | null>(null);

  // Advance status helper — shared for board, worklist, overlay footer
  const advanceAuftragStatus = useCallback(async (r: EnrichedAuftraege) => {
    const nextMap: Record<string, string> = {
      offen: 'in_bearbeitung',
      in_bearbeitung: 'abgeschlossen',
    };
    const current = lookupKey(r.fields.status) ?? 'offen';
    const next = nextMap[current];
    if (!next) return;
    const prevStatus = r.fields.status;
    // Optimistic
    const newLabel = AUFTRAG_COLUMNS.find(c => c.key === next)?.label ?? next;
    const updatedAuftraege = auftraege.map(a =>
      a.record_id === r.record_id
        ? { ...a, fields: { ...a.fields, status: { key: next, label: newLabel } } }
        : a,
    );
    // We can't directly set raw state since it's from the hook — patch via service
    try {
      await LivingAppsService.updateAuftraegeEntry(r.record_id, { status: next });
      undoToast(`Auftrag ${r.fields.auftragsnummer ?? ''} → ${newLabel}`, async () => {
        await LivingAppsService.updateAuftraegeEntry(r.record_id, { status: current });
        fetchAll();
      });
      fetchAll();
    } catch {
      fetchAll();
    }
  }, [auftraege, fetchAll]);

  // Kanban card move
  const moveAuftragCard = useCallback(async (cardId: string, newColumn: string) => {
    const rid = cardId.split(':')[1];
    if (!rid) return;
    const rec = auftraege.find(a => a.record_id === rid);
    if (!rec) return;
    const oldStatus = lookupKey(rec.fields.status) ?? 'offen';
    const newLabel = AUFTRAG_COLUMNS.find(c => c.key === newColumn)?.label ?? newColumn;
    try {
      await LivingAppsService.updateAuftraegeEntry(rid, { status: newColumn });
      undoToast(`Status → ${newLabel}`, async () => {
        await LivingAppsService.updateAuftraegeEntry(rid, { status: oldStatus });
        fetchAll();
      });
      fetchAll();
    } catch {
      fetchAll();
    }
  }, [auftraege, fetchAll]);

  const auftragCards = useMemo<KanbanCard[]>(() =>
    enrichedAuftraege
      .filter(a => !statusFilter || lookupKey(a.fields.status) === statusFilter)
      .map(a => {
        const status = lookupKey(a.fields.status) ?? 'offen';
        const tone = status === 'abgeschlossen' ? 'success'
          : status === 'in_bearbeitung' ? 'primary'
          : status === 'storniert' ? 'default'
          : 'warning';
        return {
          id: `auftrag:${a.record_id}`,
          column: status,
          title: a.kundeName ? `${a.kundeName} — ${a.fields.auftragsnummer ?? ''}` : (a.fields.auftragsnummer ?? 'Auftrag'),
          subtitle: a.fahrzeugName
            ? `${a.fahrzeugName}${a.fields.geplanter_termin ? ' · ' + formatDate(a.fields.geplanter_termin) : ''}`
            : a.fields.geplanter_termin ? formatDate(a.fields.geplanter_termin) : undefined,
          tone,
        };
      }),
    [enrichedAuftraege, statusFilter],
  );

  const today = format(clock, 'yyyy-MM-dd');

  const offeneAuftraege = enrichedAuftraege.filter(a => lookupKey(a.fields.status) === 'offen');
  const inBearbeitung = enrichedAuftraege.filter(a => lookupKey(a.fields.status) === 'in_bearbeitung');
  const überfälligeRechnungen = enrichedRechnungen.filter(r => {
    const status = lookupKey(r.fields.status);
    if (status === 'bezahlt' || status === 'storniert') return false;
    if (!r.fields.faelligkeitsdatum) return false;
    return r.fields.faelligkeitsdatum < today;
  });
  const offeneRechnungen = enrichedRechnungen.filter(r => {
    const status = lookupKey(r.fields.status);
    return status === 'offen' || status === 'ueberfaellig';
  });
  const gesamtumsatz = rechnungen
    .filter(r => lookupKey(r.fields.status) === 'bezahlt')
    .reduce((s, r) => s + (r.fields.bruttobetrag ?? 0), 0);

  const contextLine = useMemo(() => {
    if (offeneAuftraege.length === 0 && überfälligeRechnungen.length === 0) {
      return 'Alles erledigt — keine offenen Aufträge oder Mahnungen.';
    }
    const parts: string[] = [];
    if (inBearbeitung.length > 0) {
      const names = inBearbeitung.slice(0, 2).map(a => a.fields.auftragsnummer ?? '').filter(Boolean);
      parts.push(`In Arbeit: ${names.join(', ')}${inBearbeitung.length > 2 ? ` +${inBearbeitung.length - 2}` : ''}`);
    }
    if (überfälligeRechnungen.length > 0) {
      parts.push(`${überfälligeRechnungen.length} Rechnung${überfälligeRechnungen.length > 1 ? 'en' : ''} überfällig`);
    }
    return parts.join(' · ') || 'Guten Überblick verschaffen.';
  }, [offeneAuftraege, inBearbeitung, überfälligeRechnungen]);

  // ─── All hooks above this line ───
  if (loading) return <DashboardSkeleton />;
  if (error) return <DashboardError error={error} onRetry={fetchAll} />;
  // ─── Plain derivations only below ───

  const firstUeberfaellig = überfälligeRechnungen[0];
  const rechnungsNamenFn = () => namen(überfälligeRechnungen.map(r => r.kundeName ?? r.fields.rechnungsnummer ?? ''));

  return (
    <>
      {/* Page header */}
      <div className="flex items-start justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{gruss(clock)}</h1>
          <p className="text-muted-foreground mt-1 text-sm">{contextLine}</p>
        </div>
        <button
          onClick={() => { setAuftragDefaults(undefined); setAuftragEditRecord(undefined); setAuftragDialogOpen(true); }}
          className="inline-flex shrink-0 items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
        >
          <IconPlus size={16} className="shrink-0" />
          <span className="hidden sm:inline">Neuer Auftrag</span>
        </button>
      </div>

      <DashboardGrid
        variant="wide"
        hero={überfälligeRechnungen.length > 0 ? (
          <HeroBanner
            icon={<IconAlertTriangle size={18} />}
            action={{
              label: 'Rechnung ansehen',
              onClick: () => {
                if (firstUeberfaellig) overlay.replace({ type: 'rechnung', record: firstUeberfaellig });
              },
            }}
          >
            <b>{rechnungsNamenFn()}</b> — {überfälligeRechnungen.length === 1 ? 'Rechnung überfällig' : `${überfälligeRechnungen.length} Rechnungen überfällig`}, fällig war {firstUeberfaellig ? formatDate(firstUeberfaellig.fields.faelligkeitsdatum) : '—'}.
          </HeroBanner>
        ) : undefined}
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
              value={inBearbeitung.length}
              icon={<IconClock size={16} className="shrink-0" />}
              tone={inBearbeitung.length > 0 ? 'primary' : 'default'}
              onClick={() => setStatusFilter(f => f === 'in_bearbeitung' ? null : 'in_bearbeitung')}
              active={statusFilter === 'in_bearbeitung'}
            />
            <StatStripItem
              title="Abgeschlossen"
              value={enrichedAuftraege.filter(a => lookupKey(a.fields.status) === 'abgeschlossen').length}
              icon={<IconCircleCheck size={16} className="shrink-0" />}
              tone="default"
              onClick={() => setStatusFilter(f => f === 'abgeschlossen' ? null : 'abgeschlossen')}
              active={statusFilter === 'abgeschlossen'}
            />
            <StatStripItem
              title="Umsatz bezahlt"
              value={formatCurrency(gesamtumsatz)}
              icon={<IconCurrencyEuro size={16} className="shrink-0" />}
              tone={gesamtumsatz > 0 ? 'success' : 'default'}
            />
            <StatStripItem
              title="Offene Rechnungen"
              value={offeneRechnungen.length}
              icon={<IconCalendarStats size={16} className="shrink-0" />}
              tone={überfälligeRechnungen.length > 0 ? 'destructive' : offeneRechnungen.length > 0 ? 'warning' : 'default'}
            />
          </StatStrip>
        }
        primary={
          <KanbanWidget
            cards={auftragCards}
            columns={AUFTRAG_COLUMNS}
            defaultCollapsed={['storniert']}
            onCardClick={card => {
              const rid = card.id.split(':')[1];
              const rec = enrichedAuftraege.find(a => a.record_id === rid);
              if (rec) overlay.replace({ type: 'auftrag', record: rec });
            }}
            onCardMove={moveAuftragCard}
            onAddCard={column => {
              setAuftragDefaults({ status: column });
              setAuftragEditRecord(undefined);
              setAuftragDialogOpen(true);
            }}
          />
        }
        aside={
          <>
            <WorkList
              title="Überfällige & offene Rechnungen"
              items={offeneRechnungen.map(r => {
                const isUeberfaellig = lookupKey(r.fields.status) === 'ueberfaellig' ||
                  (r.fields.faelligkeitsdatum && r.fields.faelligkeitsdatum < today);
                return {
                  id: r.record_id,
                  title: r.kundeName ?? r.fields.rechnungsnummer ?? 'Rechnung',
                  secondLine: (
                    <>
                      <span className={isUeberfaellig ? 'font-medium text-destructive' : 'text-muted-foreground'}>
                        {isUeberfaellig ? 'Überfällig' : 'Offen'}
                      </span>
                      <span className="text-muted-foreground"> · {formatCurrency(r.fields.bruttobetrag ?? 0)}</span>
                      {r.fields.faelligkeitsdatum && (
                        <span className="text-muted-foreground"> · fällig {formatDate(r.fields.faelligkeitsdatum)}</span>
                      )}
                    </>
                  ),
                  action: {
                    label: 'PDF erstellen',
                    onClick: () => {
                      setPdfDefaults({ rechnung: createRecordUrl(APP_IDS.RECHNUNGEN, r.record_id) });
                      setPdfDialogOpen(true);
                    },
                  },
                };
              })}
              onItemClick={id => {
                const rec = enrichedRechnungen.find(r => r.record_id === id);
                if (rec) overlay.replace({ type: 'rechnung', record: rec });
              }}
              empty={{
                text: offeneRechnungen.length === 0
                  ? 'Alle Rechnungen beglichen — top!'
                  : 'Keine überfälligen Rechnungen.',
                action: {
                  label: 'Rechnung erstellen',
                  onClick: () => { setRechnungDefaults(undefined); setRechnungEditRecord(undefined); setRechnungDialogOpen(true); },
                },
              }}
            />
            <WorkList
              title="Bald anstehende Inspektionen"
              items={enrichedJahresinspektionPlanen
                .filter(i => i.fields.wunschtermin && i.fields.wunschtermin >= today)
                .sort((a, b) => (a.fields.wunschtermin ?? '').localeCompare(b.fields.wunschtermin ?? ''))
                .slice(0, 8)
                .map(i => ({
                  id: i.record_id,
                  title: i.fahrzeugName ?? 'Fahrzeug',
                  secondLine: (
                    <>
                      <span className="text-muted-foreground">Wunschtermin: {formatDate(i.fields.wunschtermin)}</span>
                    </>
                  ),
                }))}
              onItemClick={id => {
                const rec = jahresinspektionPlanen.find(i => i.record_id === id);
                if (rec) overlay.replace({ type: 'inspektion', record: rec });
              }}
              empty={{
                text: 'Keine Inspektionen geplant.',
                action: { label: 'Inspektion planen', onClick: () => window.location.assign('#/intents/jahresinspektion-planen') },
              }}
            />
          </>
        }
      />

      {/* Dialogs */}
      <AuftraegeDialog
        open={auftragDialogOpen}
        onClose={() => setAuftragDialogOpen(false)}
        onSubmit={async (fields) => {
          if (auftragEditRecord) {
            await LivingAppsService.updateAuftraegeEntry(auftragEditRecord.record_id, fields);
          } else {
            await LivingAppsService.createAuftraegeEntry(fields);
          }
          fetchAll();
        }}
        defaultValues={auftragEditRecord?.fields ?? auftragDefaults}
        recordId={auftragEditRecord?.record_id}
        kundenList={kunden}
        fahrzeugeList={fahrzeuge}
        enablePhotoScan={AI_PHOTO_SCAN['Auftraege']}
        enablePhotoLocation={AI_PHOTO_LOCATION['Auftraege']}
      />

      <RechnungenDialog
        open={rechnungDialogOpen}
        onClose={() => setRechnungDialogOpen(false)}
        onSubmit={async (fields) => {
          if (rechnungEditRecord) {
            await LivingAppsService.updateRechnungenEntry(rechnungEditRecord.record_id, fields);
          } else {
            await LivingAppsService.createRechnungenEntry(fields);
          }
          fetchAll();
        }}
        defaultValues={rechnungEditRecord?.fields ?? rechnungDefaults}
        recordId={rechnungEditRecord?.record_id}
        kundenList={kunden}
        auftraegeList={auftraege}
        enablePhotoScan={AI_PHOTO_SCAN['Rechnungen']}
        enablePhotoLocation={AI_PHOTO_LOCATION['Rechnungen']}
      />

      <RechnungsPdfErstellenDialog
        open={pdfDialogOpen}
        onClose={() => setPdfDialogOpen(false)}
        onSubmit={async (fields) => {
          await LivingAppsService.createRechnungsPdfErstellenEntry(fields);
          fetchAll();
        }}
        defaultValues={pdfDefaults}
        rechnungenList={rechnungen}
        enablePhotoScan={AI_PHOTO_SCAN['RechnungsPdfErstellen']}
        enablePhotoLocation={AI_PHOTO_LOCATION['RechnungsPdfErstellen']}
      />

      {/* Overlay stack */}
      <RecordOverlayHost
        overlay={overlay}
        render={top => {
          if (top.type === 'auftrag') {
            const r = top.record;
            return (
              <>
                <RecordHeader
                  title={r.kundeName ? `${r.kundeName} — ${r.fields.auftragsnummer ?? ''}` : (r.fields.auftragsnummer ?? 'Auftrag')}
                  subtitle={r.fields.status?.label}
                />
                <AuftraegeDetails
                  record={r}
                  kundenList={kunden}
                  onOpenKunden={k => overlay.push({ type: 'kunde', record: k })}
                  fahrzeugeList={fahrzeuge}
                  onOpenFahrzeuge={f => overlay.push({ type: 'fahrzeug', record: f })}
                  rechnungenList={rechnungen}
                  onOpenRechnungen={re => {
                    const enriched = enrichedRechnungen.find(x => x.record_id === re.record_id);
                    if (enriched) overlay.push({ type: 'rechnung', record: enriched });
                  }}
                  onAddRechnungen={() => {
                    setRechnungDefaults({ auftrag: r.record_id, kunde: extractRecordId(r.fields.kunde) ?? undefined });
                    setRechnungEditRecord(undefined);
                    setRechnungDialogOpen(true);
                  }}
                />
              </>
            );
          }
          if (top.type === 'rechnung') {
            const r = top.record;
            return (
              <>
                <RecordHeader
                  title={r.fields.rechnungsnummer ?? 'Rechnung'}
                  subtitle={r.kundeName}
                />
                <RechnungenDetails
                  record={r}
                  kundenList={kunden}
                  onOpenKunden={k => overlay.push({ type: 'kunde', record: k })}
                  auftraegeList={auftraege}
                  onOpenAuftraege={a => {
                    const enriched = enrichedAuftraege.find(x => x.record_id === a.record_id);
                    if (enriched) overlay.push({ type: 'auftrag', record: enriched });
                  }}
                  rechnungsPdfErstellenList={rechnungsPdfErstellen}
                  onOpenRechnungsPdfErstellen={p => overlay.push({ type: 'pdferstellen', record: p })}
                  onAddRechnungsPdfErstellen={() => {
                    setPdfDefaults({ rechnung: createRecordUrl(APP_IDS.RECHNUNGEN, r.record_id) });
                    setPdfDialogOpen(true);
                  }}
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
                  subtitle={[r.fields.marke, r.fields.modell].filter(Boolean).join(' ')}
                />
                <FahrzeugeDetails
                  record={r}
                  kundenList={kunden}
                  onOpenKunden={k => overlay.push({ type: 'kunde', record: k })}
                  auftraegeList={auftraege}
                  onOpenAuftraege={a => {
                    const enriched = enrichedAuftraege.find(x => x.record_id === a.record_id);
                    if (enriched) overlay.push({ type: 'auftrag', record: enriched });
                  }}
                  onAddAuftraege={() => {
                    setAuftragDefaults({ fahrzeug: r.record_id });
                    setAuftragEditRecord(undefined);
                    setAuftragDialogOpen(true);
                  }}
                  jahresinspektionPlanenList={jahresinspektionPlanen}
                  onOpenJahresinspektionPlanen={i => overlay.push({ type: 'inspektion', record: i })}
                  onAddJahresinspektionPlanen={() => window.location.assign(`#/intents/jahresinspektion-planen`)}
                />
              </>
            );
          }
          if (top.type === 'kunde') {
            const r = top.record;
            return (
              <>
                <RecordHeader
                  title={`${r.fields.vorname ?? ''} ${r.fields.nachname ?? ''}`.trim() || 'Kunde'}
                  subtitle={r.fields.telefon}
                />
                <KundenDetails
                  record={r}
                  fahrzeugeList={fahrzeuge}
                  onOpenFahrzeuge={f => overlay.push({ type: 'fahrzeug', record: f })}
                  onAddFahrzeuge={() => overlay.close()}
                  auftraegeList={auftraege}
                  onOpenAuftraege={a => {
                    const enriched = enrichedAuftraege.find(x => x.record_id === a.record_id);
                    if (enriched) overlay.push({ type: 'auftrag', record: enriched });
                  }}
                  onAddAuftraege={() => {
                    setAuftragDefaults({ kunde: r.record_id });
                    setAuftragEditRecord(undefined);
                    setAuftragDialogOpen(true);
                  }}
                  rechnungenList={rechnungen}
                  onOpenRechnungen={re => {
                    const enriched = enrichedRechnungen.find(x => x.record_id === re.record_id);
                    if (enriched) overlay.push({ type: 'rechnung', record: enriched });
                  }}
                  onAddRechnungen={() => {
                    setRechnungDefaults({ kunde: r.record_id });
                    setRechnungEditRecord(undefined);
                    setRechnungDialogOpen(true);
                  }}
                />
              </>
            );
          }
          if (top.type === 'inspektion') {
            const r = top.record;
            const fahrzeug = fahrzeuge.find(f => f.record_id === extractRecordId(r.fields.fahrzeug));
            return (
              <>
                <RecordHeader
                  title={fahrzeug ? `${fahrzeug.fields.kennzeichen} — Jahresinspektion` : 'Jahresinspektion'}
                  subtitle={formatDate(r.fields.wunschtermin)}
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
            const rechnung = rechnungen.find(re => re.record_id === extractRecordId(r.fields.rechnung));
            return (
              <>
                <RecordHeader
                  title={rechnung ? `PDF — ${rechnung.fields.rechnungsnummer ?? ''}` : 'Rechnungs-PDF'}
                  subtitle={formatDate(r.fields.erstellt_am)}
                />
                <RechnungsPdfErstellenDetails
                  record={r}
                  rechnungenList={rechnungen}
                  onOpenRechnungen={re => {
                    const enriched = enrichedRechnungen.find(x => x.record_id === re.record_id);
                    if (enriched) overlay.push({ type: 'rechnung', record: enriched });
                  }}
                />
              </>
            );
          }
          return null;
        }}
        footer={top => {
          if (top.type === 'auftrag') {
            const r = top.record;
            const status = lookupKey(r.fields.status) ?? 'offen';
            if (status === 'offen' || status === 'in_bearbeitung') {
              const nextLabel = status === 'offen' ? 'In Bearbeitung' : 'Abgeschlossen';
              return { label: `→ ${nextLabel}`, onClick: () => { void advanceAuftragStatus(r); overlay.close(); } };
            }
          }
          if (top.type === 'rechnung') {
            const r = top.record;
            const status = lookupKey(r.fields.status) ?? 'offen';
            if (status === 'offen' || status === 'ueberfaellig') {
              return {
                label: 'Als bezahlt markieren',
                onClick: async () => {
                  await LivingAppsService.updateRechnungenEntry(r.record_id, { status: 'bezahlt' });
                  undoToast(`Rechnung ${r.fields.rechnungsnummer ?? ''} bezahlt`, async () => {
                    await LivingAppsService.updateRechnungenEntry(r.record_id, { status: status });
                    fetchAll();
                  });
                  fetchAll();
                  overlay.close();
                },
              };
            }
          }
          return undefined;
        }}
        onEdit={top => {
          if (top.type === 'auftrag') {
            setAuftragEditRecord(top.record);
            setAuftragDefaults(undefined);
            setAuftragDialogOpen(true);
          }
          if (top.type === 'rechnung') {
            setRechnungEditRecord(top.record);
            setRechnungDefaults(undefined);
            setRechnungDialogOpen(true);
          }
        }}
      />
    </>
  );
}
