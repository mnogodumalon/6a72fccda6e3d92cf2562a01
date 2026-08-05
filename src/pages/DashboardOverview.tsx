import { useState, useMemo, useCallback } from 'react';
import { format } from 'date-fns';
import {
  IconAlertTriangle,
  IconTool,
  IconFileInvoice,
  IconPlus,
  IconCalendarPlus,
} from '@tabler/icons-react';
import { useDashboardData } from '@/hooks/useDashboardData';
import { enrichFahrzeuge, enrichAuftraege, enrichRechnungen, enrichJahresinspektionPlanen, enrichRechnungsPdfErstellen } from '@/lib/enrich';
import type { EnrichedAuftraege, EnrichedRechnungen } from '@/types/enriched';
import type { Kunden, Fahrzeuge, Auftraege, Rechnungen, JahresinspektionPlanen, RechnungsPdfErstellen } from '@/types/app';
import { APP_IDS, LOOKUP_OPTIONS } from '@/types/app';
import { LivingAppsService, extractRecordId, createRecordUrl } from '@/services/livingAppsService';
import { formatDate, formatCurrency, lookupKey } from '@/lib/formatters';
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
import { AuftraegeDialog, type AuftraegeDialogDefaults } from '@/components/dialogs/AuftraegeDialog';
import { RechnungenDialog, type RechnungenDialogDefaults } from '@/components/dialogs/RechnungenDialog';
import { AI_PHOTO_SCAN, AI_PHOTO_LOCATION } from '@/config/ai-features';
import { useClock, gruss, namen, undoToast } from '@/lib/polish';

type OverlayItem =
  | { type: 'auftrag'; id: string }
  | { type: 'rechnung'; id: string }
  | { type: 'kunde'; id: string }
  | { type: 'fahrzeug'; id: string }
  | { type: 'jahresinspektion'; id: string }
  | { type: 'pdferstellen'; id: string };

const AUFTRAG_COLUMNS: KanbanColumn[] = (LOOKUP_OPTIONS['auftraege']?.['status'] ?? []).map(o => ({
  key: o.key,
  label: o.label,
}));

function toneForAuftragStatus(status: string | undefined): KanbanTone {
  if (status === 'abgeschlossen') return 'success';
  if (status === 'in_bearbeitung') return 'primary';
  if (status === 'storniert') return 'default';
  return 'warning';
}

export default function DashboardOverview() {
  const {
    kunden, fahrzeuge, auftraege, setAuftraege, rechnungen, setRechnungen,
    jahresinspektionPlanen, rechnungsPdfErstellen,
    kundenMap, fahrzeugeMap, auftraegeMap, rechnungenMap,
    loading, error, fetchAll,
  } = useDashboardData();

  const clock = useClock();
  const overlay = useRecordOverlayStack<OverlayItem>();

  const [auftraegeDialogOpen, setAuftraegeDialogOpen] = useState(false);
  const [auftraegeDialogDefaults, setAuftraegeDialogDefaults] = useState<AuftraegeDialogDefaults | undefined>(undefined);
  const [editingAuftrag, setEditingAuftrag] = useState<Auftraege | null>(null);

  const [rechnungenDialogOpen, setRechnungenDialogOpen] = useState(false);
  const [rechnungenDialogDefaults, setRechnungenDialogDefaults] = useState<RechnungenDialogDefaults | undefined>(undefined);
  const [editingRechnung, setEditingRechnung] = useState<Rechnungen | null>(null);

  const enrichedFahrzeuge = enrichFahrzeuge(fahrzeuge, { kundenMap });
  const enrichedAuftraege = enrichAuftraege(auftraege, { kundenMap, fahrzeugeMap });
  const enrichedRechnungen = enrichRechnungen(rechnungen, { kundenMap, auftraegeMap });
  const enrichedJahresinspektionPlanen = enrichJahresinspektionPlanen(jahresinspektionPlanen, { fahrzeugeMap });
  const enrichedRechnungsPdfErstellen = enrichRechnungsPdfErstellen(rechnungsPdfErstellen, { rechnungenMap });

  // ─── Every hook goes ABOVE this line ───
  if (loading) return <DashboardSkeleton />;
  if (error) return <DashboardError error={error} onRetry={fetchAll} />;
  // ─── Below: plain derivations only ───

  const today = format(clock, 'yyyy-MM-dd');

  // Derived state
  const offeneAuftraege = enrichedAuftraege.filter(a => lookupKey(a.fields.status) === 'offen');
  const inBearbeitungAuftraege = enrichedAuftraege.filter(a => lookupKey(a.fields.status) === 'in_bearbeitung');
  const ueberfaelligeRechnungen = enrichedRechnungen.filter(r =>
    lookupKey(r.fields.status) === 'ueberfaellig' ||
    (lookupKey(r.fields.status) === 'offen' && r.fields.faelligkeitsdatum && r.fields.faelligkeitsdatum < today)
  );
  const offeneRechnungen = enrichedRechnungen.filter(r => lookupKey(r.fields.status) === 'offen');

  // KPI
  const ausstehendBetrag = offeneRechnungen.reduce((s, r) => s + (r.fields.bruttobetrag ?? 0), 0);
  const ueberfaelligBetrag = ueberfaelligeRechnungen.reduce((s, r) => s + (r.fields.bruttobetrag ?? 0), 0);

  // Context line
  const inBearbeitungNamen = namen(inBearbeitungAuftraege.map(a => a.kundeName));
  const contextLine = inBearbeitungAuftraege.length > 0
    ? `${inBearbeitungAuftraege.length} Auftrag${inBearbeitungAuftraege.length !== 1 ? '…e' : ''} in Bearbeitung — ${inBearbeitungNamen}.`
    : auftraege.length === 0
    ? 'Noch keine Aufträge — leg gleich den ersten an.'
    : 'Alle Aufträge aktuell ohne aktive Bearbeitung.';

  // Advance helper: Auftrag status forward
  const advanceAuftrag = async (auftrag: EnrichedAuftraege) => {
    const currentStatus = lookupKey(auftrag.fields.status) ?? 'offen';
    const nextMap: Record<string, string> = {
      offen: 'in_bearbeitung',
      in_bearbeitung: 'abgeschlossen',
    };
    const nextKey = nextMap[currentStatus];
    if (!nextKey) return;
    const nextLabel = AUFTRAG_COLUMNS.find(c => c.key === nextKey)?.label ?? nextKey;
    const prevStatus = auftrag.fields.status;
    setAuftraege(prev =>
      prev.map(a =>
        a.record_id === auftrag.record_id
          ? { ...a, fields: { ...a.fields, status: { key: nextKey, label: nextLabel } } }
          : a
      )
    );
    undoToast(`Auftrag ${auftrag.fields.auftragsnummer ?? ''} → ${nextLabel}`, async () => {
      setAuftraege(prev =>
        prev.map(a =>
          a.record_id === auftrag.record_id
            ? { ...a, fields: { ...a.fields, status: prevStatus } }
            : a
        )
      );
      try { await LivingAppsService.updateAuftraegeEntry(auftrag.record_id, { status: currentStatus }); }
      catch { fetchAll(); }
    });
    try { await LivingAppsService.updateAuftraegeEntry(auftrag.record_id, { status: nextKey }); }
    catch { fetchAll(); }
  };

  // Mark rechnung as bezahlt
  const markBezahlt = async (rechnung: EnrichedRechnungen) => {
    const prevStatus = rechnung.fields.status;
    setRechnungen(prev =>
      prev.map(r =>
        r.record_id === rechnung.record_id
          ? { ...r, fields: { ...r.fields, status: { key: 'bezahlt', label: 'Bezahlt' } } }
          : r
      )
    );
    undoToast(`Rechnung ${rechnung.fields.rechnungsnummer ?? ''} als bezahlt markiert`, async () => {
      setRechnungen(prev =>
        prev.map(r =>
          r.record_id === rechnung.record_id
            ? { ...r, fields: { ...r.fields, status: prevStatus } }
            : r
        )
      );
      try { await LivingAppsService.updateRechnungenEntry(rechnung.record_id, { status: 'ueberfaellig' }); }
      catch { fetchAll(); }
    });
    try { await LivingAppsService.updateRechnungenEntry(rechnung.record_id, { status: 'bezahlt' }); }
    catch { fetchAll(); }
  };

  // Kanban cards
  const auftragCards: KanbanCard[] = enrichedAuftraege
    .sort((a, b) => (a.fields.geplanter_termin ?? '').localeCompare(b.fields.geplanter_termin ?? ''))
    .map(a => {
      const status = lookupKey(a.fields.status) ?? 'offen';
      return {
        id: `auftrag:${a.record_id}`,
        column: status,
        title: a.fields.auftragsnummer ?? 'Ohne Nr.',
        subtitle: [a.kundeName, a.fahrzeugName].filter(Boolean).join(' · ') || undefined,
        tone: toneForAuftragStatus(status),
      };
    });

  // Open card handlers
  const openAuftragCreate = (defaultVals?: AuftraegeDialogDefaults) => {
    setEditingAuftrag(null);
    setAuftraegeDialogDefaults(defaultVals);
    setAuftraegeDialogOpen(true);
  };

  const openRechnungCreate = (defaultVals?: RechnungenDialogDefaults) => {
    setEditingRechnung(null);
    setRechnungenDialogDefaults(defaultVals);
    setRechnungenDialogOpen(true);
  };

  // Kanban card move
  const moveAuftragCard = async (cardId: string, newColumn: string) => {
    const rid = cardId.split(':')[1];
    if (!rid) return;
    const auftrag = auftraege.find(a => a.record_id === rid);
    if (!auftrag) return;
    const newLabel = AUFTRAG_COLUMNS.find(c => c.key === newColumn)?.label ?? newColumn;
    const prevStatus = auftrag.fields.status;
    setAuftraege(prev =>
      prev.map(a =>
        a.record_id === rid
          ? { ...a, fields: { ...a.fields, status: { key: newColumn, label: newLabel } } }
          : a
      )
    );
    undoToast(`Status → ${newLabel}`, async () => {
      setAuftraege(prev =>
        prev.map(a =>
          a.record_id === rid
            ? { ...a, fields: { ...a.fields, status: prevStatus } }
            : a
        )
      );
      try { await LivingAppsService.updateAuftraegeEntry(rid, { status: lookupKey(prevStatus) ?? 'offen' }); }
      catch { fetchAll(); }
    });
    try { await LivingAppsService.updateAuftraegeEntry(rid, { status: newColumn }); }
    catch { fetchAll(); }
  };

  // Resolve lookup helpers for overlay
  const findAuftrag = (id: string) => auftraege.find(a => a.record_id === id);
  const findRechnung = (id: string) => rechnungen.find(r => r.record_id === id);
  const findKunde = (id: string) => kunden.find(k => k.record_id === id);
  const findFahrzeug = (id: string) => fahrzeuge.find(f => f.record_id === id);
  const findJahresinspektion = (id: string) => jahresinspektionPlanen.find(j => j.record_id === id);
  const findPdfErstellen = (id: string) => rechnungsPdfErstellen.find(p => p.record_id === id);

  // Empty app
  if (auftraege.length === 0 && rechnungen.length === 0 && kunden.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-24 gap-6">
        <IconTool size={48} className="text-muted-foreground" />
        <div className="text-center">
          <h1 className="text-2xl font-bold text-foreground mb-2">Werkstatt einrichten</h1>
          <p className="text-muted-foreground max-w-sm">Leg deinen ersten Auftrag an und starte mit der Arbeit.</p>
        </div>
        <button
          className="inline-flex items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
          onClick={() => openAuftragCreate()}
        >
          <IconPlus size={16} />
          Ersten Auftrag anlegen
        </button>
        <AuftraegeDialog
          open={auftraegeDialogOpen}
          onClose={() => setAuftraegeDialogOpen(false)}
          onSubmit={async (fields) => { await LivingAppsService.createAuftraegeEntry(fields); fetchAll(); }}
          defaultValues={auftraegeDialogDefaults}
          kundenList={kunden}
          fahrzeugeList={fahrzeuge}
          enablePhotoScan={AI_PHOTO_SCAN['Auftraege']}
          enablePhotoLocation={AI_PHOTO_LOCATION['Auftraege']}
        />
      </div>
    );
  }

  return (
    <>
      {/* Page header */}
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold text-foreground">{gruss(clock)}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{contextLine}</p>
        </div>
        <button
          className="inline-flex shrink-0 items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
          onClick={() => openAuftragCreate()}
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
            action={{
              label: 'Als bezahlt markieren',
              onClick: () => markBezahlt(ueberfaelligeRechnungen[0]),
            }}
          >
            <b>{ueberfaelligeRechnungen.length} überfällige Rechnung{ueberfaelligeRechnungen.length !== 1 ? 'en' : ''}</b>
            {' '}({formatCurrency(ueberfaelligBetrag)}) —{' '}
            {ueberfaelligeRechnungen[0].kundeName ? (
              <>von <b>{ueberfaelligeRechnungen[0].kundeName}</b>{ueberfaelligeRechnungen.length > 1 ? ` +${ueberfaelligeRechnungen.length - 1} weitere` : ''}</>
            ) : (
              <>Rechnung {ueberfaelligeRechnungen[0].fields.rechnungsnummer}</>
            )}
            {ueberfaelligeRechnungen[0].fields.faelligkeitsdatum
              ? <>, fällig seit {formatDate(ueberfaelligeRechnungen[0].fields.faelligkeitsdatum)}</>
              : null}
            .
          </HeroBanner>
        )}
        kpis={
          <StatStrip>
            <StatStripItem
              title="Offene Aufträge"
              value={offeneAuftraege.length}
              icon={<IconTool size={14} />}
              tone={offeneAuftraege.length > 0 ? 'warning' : 'default'}
            />
            <StatStripItem
              title="In Bearbeitung"
              value={inBearbeitungAuftraege.length}
              icon={<IconTool size={14} />}
              tone={inBearbeitungAuftraege.length > 0 ? 'primary' : 'default'}
            />
            <StatStripItem
              title="Offene Rechnungen"
              value={formatCurrency(ausstehendBetrag)}
              icon={<IconFileInvoice size={14} />}
              tone={offeneRechnungen.length > 0 ? 'warning' : 'default'}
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
              if (rid) overlay.replace({ type: 'auftrag', id: rid });
            }}
            onCardMove={moveAuftragCard}
            onAddCard={column => openAuftragCreate({ status: column })}
          />
        }
        aside={
          <>
            <WorkList
              title="Überfällige & offene Rechnungen"
              items={[...ueberfaelligeRechnungen, ...offeneRechnungen.filter(r => !ueberfaelligeRechnungen.some(u => u.record_id === r.record_id))]
                .slice(0, 8)
                .map(r => ({
                  id: r.record_id,
                  title: r.kundeName || r.fields.rechnungsnummer || 'Rechnung',
                  secondLine: (
                    <>
                      <span className={lookupKey(r.fields.status) === 'ueberfaellig' ? 'font-medium text-destructive' : 'font-medium text-warning'}>
                        {r.fields.status?.label ?? ''}
                      </span>
                      {r.fields.faelligkeitsdatum && (
                        <span className="text-muted-foreground"> · fällig {formatDate(r.fields.faelligkeitsdatum)}</span>
                      )}
                      {r.fields.bruttobetrag != null && (
                        <span className="text-muted-foreground"> · {formatCurrency(r.fields.bruttobetrag)}</span>
                      )}
                    </>
                  ),
                  action: lookupKey(r.fields.status) !== 'bezahlt'
                    ? { label: '✓ Bezahlt', onClick: () => markBezahlt(r) }
                    : undefined,
                }))}
              onItemClick={id => overlay.replace({ type: 'rechnung', id })}
              empty={{
                text: 'Alle Rechnungen beglichen — super!',
                action: { label: 'Neue Rechnung', onClick: () => openRechnungCreate() },
              }}
            />
            <WorkList
              title="Aufträge heute & demnächst"
              items={enrichedAuftraege
                .filter(a => {
                  const st = lookupKey(a.fields.status);
                  return st === 'offen' || st === 'in_bearbeitung';
                })
                .sort((a, b) => (a.fields.geplanter_termin ?? 'z').localeCompare(b.fields.geplanter_termin ?? 'z'))
                .slice(0, 6)
                .map(a => {
                  const status = lookupKey(a.fields.status) ?? 'offen';
                  const nextLabel = status === 'offen' ? 'In Bearbeitung' : 'Abschließen';
                  return {
                    id: a.record_id,
                    title: a.fields.auftragsnummer
                      ? `${a.fields.auftragsnummer} · ${a.kundeName || a.fahrzeugName}`
                      : (a.kundeName || a.fahrzeugName || 'Auftrag'),
                    secondLine: (
                      <>
                        <span className={status === 'in_bearbeitung' ? 'font-medium text-primary' : 'font-medium text-warning'}>
                          {a.fields.status?.label ?? ''}
                        </span>
                        {a.fields.geplanter_termin && (
                          <span className="text-muted-foreground"> · {formatDate(a.fields.geplanter_termin)}</span>
                        )}
                      </>
                    ),
                    action: status !== 'abgeschlossen' && status !== 'storniert'
                      ? { label: `→ ${nextLabel}`, onClick: () => advanceAuftrag(a) }
                      : undefined,
                  };
                })}
              onItemClick={id => overlay.replace({ type: 'auftrag', id })}
              empty={{
                text: 'Keine offenen Aufträge — alles erledigt!',
                action: { label: 'Jahresinspektion planen', onClick: () => setAuftraegeDialogOpen(true) },
              }}
            />
          </>
        }
      />

      {/* Dialogs */}
      <AuftraegeDialog
        open={auftraegeDialogOpen}
        onClose={() => { setAuftraegeDialogOpen(false); setEditingAuftrag(null); setAuftraegeDialogDefaults(undefined); }}
        onSubmit={async (fields) => {
          if (editingAuftrag) {
            await LivingAppsService.updateAuftraegeEntry(editingAuftrag.record_id, fields);
          } else {
            await LivingAppsService.createAuftraegeEntry(fields);
          }
          fetchAll();
        }}
        defaultValues={editingAuftrag ? editingAuftrag.fields as AuftraegeDialogDefaults : auftraegeDialogDefaults}
        recordId={editingAuftrag?.record_id}
        kundenList={kunden}
        fahrzeugeList={fahrzeuge}
        enablePhotoScan={AI_PHOTO_SCAN['Auftraege']}
        enablePhotoLocation={AI_PHOTO_LOCATION['Auftraege']}
      />

      <RechnungenDialog
        open={rechnungenDialogOpen}
        onClose={() => { setRechnungenDialogOpen(false); setEditingRechnung(null); setRechnungenDialogDefaults(undefined); }}
        onSubmit={async (fields) => {
          if (editingRechnung) {
            await LivingAppsService.updateRechnungenEntry(editingRechnung.record_id, fields);
          } else {
            await LivingAppsService.createRechnungenEntry(fields);
          }
          fetchAll();
        }}
        defaultValues={editingRechnung ? editingRechnung.fields as RechnungenDialogDefaults : rechnungenDialogDefaults}
        recordId={editingRechnung?.record_id}
        kundenList={kunden}
        auftraegeList={auftraege}
        enablePhotoScan={AI_PHOTO_SCAN['Rechnungen']}
        enablePhotoLocation={AI_PHOTO_LOCATION['Rechnungen']}
      />

      {/* Overlay stack — one host for the whole page */}
      <RecordOverlayHost
        overlay={overlay}
        render={top => {
          if (top.type === 'auftrag') {
            const a = findAuftrag(top.id);
            if (!a) return null;
            const ea = enrichedAuftraege.find(e => e.record_id === top.id) ?? { ...a, kundeName: '', fahrzeugName: '' };
            return (
              <>
                <RecordHeader
                  title={a.fields.auftragsnummer ?? 'Auftrag'}
                  subtitle={[ea.kundeName, ea.fahrzeugName].filter(Boolean).join(' · ') || a.fields.status?.label}
                  badges={a.fields.status ? <span className="inline-flex items-center rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">{a.fields.status.label}</span> : undefined}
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
                    overlay.close();
                    openRechnungCreate({ auftrag: a.record_id, kunde: extractRecordId(a.fields.kunde) ?? undefined });
                  }}
                />
              </>
            );
          }
          if (top.type === 'rechnung') {
            const r = findRechnung(top.id);
            if (!r) return null;
            const er = enrichedRechnungen.find(e => e.record_id === top.id) ?? { ...r, kundeName: '', auftragName: '' };
            return (
              <>
                <RecordHeader
                  title={r.fields.rechnungsnummer ?? 'Rechnung'}
                  subtitle={[er.kundeName, r.fields.status?.label].filter(Boolean).join(' · ')}
                />
                <RechnungenDetails
                  record={r}
                  kundenList={kunden}
                  onOpenKunden={k => overlay.push({ type: 'kunde', id: k.record_id })}
                  auftraegeList={auftraege}
                  onOpenAuftraege={a => overlay.push({ type: 'auftrag', id: a.record_id })}
                  rechnungsPdfErstellenList={rechnungsPdfErstellen}
                  onOpenRechnungsPdfErstellen={p => overlay.push({ type: 'pdferstellen', id: p.record_id })}
                  onAddRechnungsPdfErstellen={() => { /* handled by intent */ }}
                />
              </>
            );
          }
          if (top.type === 'kunde') {
            const k = findKunde(top.id);
            if (!k) return null;
            return (
              <>
                <RecordHeader
                  title={[k.fields.vorname, k.fields.nachname].filter(Boolean).join(' ') || 'Kunde'}
                  subtitle={[k.fields.email, k.fields.telefon].filter(Boolean).join(' · ')}
                />
                <KundenDetails
                  record={k}
                  fahrzeugeList={fahrzeuge}
                  onOpenFahrzeuge={f => overlay.push({ type: 'fahrzeug', id: f.record_id })}
                  onAddFahrzeuge={() => {}}
                  auftraegeList={auftraege}
                  onOpenAuftraege={a => overlay.push({ type: 'auftrag', id: a.record_id })}
                  onAddAuftraege={() => openAuftragCreate({ kunde: k.record_id })}
                  rechnungenList={rechnungen}
                  onOpenRechnungen={r => overlay.push({ type: 'rechnung', id: r.record_id })}
                  onAddRechnungen={() => openRechnungCreate({ kunde: k.record_id })}
                />
              </>
            );
          }
          if (top.type === 'fahrzeug') {
            const f = findFahrzeug(top.id);
            if (!f) return null;
            const ef = enrichedFahrzeuge.find(e => e.record_id === top.id) ?? { ...f, kundeName: '' };
            return (
              <>
                <RecordHeader
                  title={[f.fields.marke, f.fields.modell, f.fields.kennzeichen].filter(Boolean).join(' ') || 'Fahrzeug'}
                  subtitle={ef.kundeName || undefined}
                />
                <FahrzeugeDetails
                  record={f}
                  kundenList={kunden}
                  onOpenKunden={k => overlay.push({ type: 'kunde', id: k.record_id })}
                  auftraegeList={auftraege}
                  onOpenAuftraege={a => overlay.push({ type: 'auftrag', id: a.record_id })}
                  onAddAuftraege={() => openAuftragCreate({ fahrzeug: f.record_id })}
                  jahresinspektionPlanenList={jahresinspektionPlanen}
                  onOpenJahresinspektionPlanen={j => overlay.push({ type: 'jahresinspektion', id: j.record_id })}
                  onAddJahresinspektionPlanen={() => {}}
                />
              </>
            );
          }
          if (top.type === 'jahresinspektion') {
            const j = findJahresinspektion(top.id);
            if (!j) return null;
            const ej = enrichedJahresinspektionPlanen.find(e => e.record_id === top.id) ?? { ...j, fahrzeugName: '' };
            return (
              <>
                <RecordHeader
                  title={`Jahresinspektion · ${ej.fahrzeugName || 'Fahrzeug'}`}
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
          if (top.type === 'pdferstellen') {
            const p = findPdfErstellen(top.id);
            if (!p) return null;
            const ep = enrichedRechnungsPdfErstellen.find(e => e.record_id === top.id) ?? { ...p, rechnungName: '' };
            return (
              <>
                <RecordHeader
                  title={`PDF · ${ep.rechnungName || 'Rechnung'}`}
                  subtitle={p.fields.erstellt_am ? formatDate(p.fields.erstellt_am) : undefined}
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
            const a = findAuftrag(top.id);
            const ea = a ? enrichedAuftraege.find(e => e.record_id === top.id) : undefined;
            const status = lookupKey(a?.fields.status);
            if (ea && (status === 'offen' || status === 'in_bearbeitung')) {
              const nextLabel = status === 'offen' ? 'In Bearbeitung setzen' : 'Als abgeschlossen markieren';
              return { label: nextLabel, onClick: () => advanceAuftrag(ea) };
            }
          }
          if (top.type === 'rechnung') {
            const r = findRechnung(top.id);
            const er = r ? enrichedRechnungen.find(e => e.record_id === top.id) : undefined;
            const status = lookupKey(r?.fields.status);
            if (er && (status === 'offen' || status === 'ueberfaellig')) {
              return { label: 'Als bezahlt markieren', onClick: () => markBezahlt(er) };
            }
          }
          return undefined;
        }}
        onEdit={top => {
          if (top.type === 'auftrag') {
            const a = findAuftrag(top.id);
            if (a) { setEditingAuftrag(a); setAuftraegeDialogOpen(true); }
          }
          if (top.type === 'rechnung') {
            const r = findRechnung(top.id);
            if (r) { setEditingRechnung(r); setRechnungenDialogOpen(true); }
          }
        }}
      />
    </>
  );
}
