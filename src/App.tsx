import '@/lib/sentry';
import '@/lib/stale-bundle';
import { lazy, Suspense } from 'react';
import { HashRouter, Routes, Route } from 'react-router-dom';
import { ActionsProvider } from '@/context/ActionsContext';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { ErrorBusProvider } from '@/components/ErrorBus';
import { Layout } from '@/components/Layout';
import DashboardOverview from '@/pages/DashboardOverview';
import AdminPage from '@/pages/AdminPage';
import PublicPagesAdmin from '@/pages/PublicPagesAdmin';
import KundenPage from '@/pages/KundenPage';
import KundenDetailPage from '@/pages/KundenDetailPage';
import FahrzeugePage from '@/pages/FahrzeugePage';
import FahrzeugeDetailPage from '@/pages/FahrzeugeDetailPage';
import AuftraegePage from '@/pages/AuftraegePage';
import AuftraegeDetailPage from '@/pages/AuftraegeDetailPage';
import RechnungenPage from '@/pages/RechnungenPage';
import RechnungenDetailPage from '@/pages/RechnungenDetailPage';
import JahresinspektionPlanenDetailPage from '@/pages/JahresinspektionPlanenDetailPage';
import RechnungsPdfErstellenDetailPage from '@/pages/RechnungsPdfErstellenDetailPage';
// <custom:imports>
import JahresinspektionIntent from '@/pages/intents/JahresinspektionIntent';
import RechnungPdfIntent from '@/pages/intents/RechnungPdfIntent';
const JahresinspektionPlanenPage = lazy(() => import('@/pages/intents/JahresinspektionPlanenPage'));
const RechnungPdfErstellenPage = lazy(() => import('@/pages/intents/RechnungPdfErstellenPage'));
// </custom:imports>

// Lazy: public pages live outside <Layout> and only load on /#/public/:slug —
// dashboard users never pay for them, anonymous visitors skip the dashboard.
const PublicPage = lazy(() => import('@/pages/public/PublicPage'));

export default function App() {
  return (
    <ErrorBoundary>
      <ErrorBusProvider>
        <HashRouter>
          <ActionsProvider>
            <Routes>
              <Route path="public/:slug" element={<Suspense fallback={null}><PublicPage /></Suspense>} />
              <Route element={<Layout />}>
                <Route index element={<DashboardOverview />} />
                <Route path="kunden" element={<KundenPage />} />
                <Route path="kunden/:id" element={<KundenDetailPage />} />
                <Route path="fahrzeuge" element={<FahrzeugePage />} />
                <Route path="fahrzeuge/:id" element={<FahrzeugeDetailPage />} />
                <Route path="auftraege" element={<AuftraegePage />} />
                <Route path="auftraege/:id" element={<AuftraegeDetailPage />} />
                <Route path="rechnungen" element={<RechnungenPage />} />
                <Route path="rechnungen/:id" element={<RechnungenDetailPage />} />
                <Route path="jahresinspektion-planen" element={<Suspense fallback={null}><JahresinspektionPlanenPage /></Suspense>} />
                <Route path="jahresinspektion-planen/:id" element={<JahresinspektionPlanenDetailPage />} />
                <Route path="rechnungs-pdf-erstellen" element={<Suspense fallback={null}><RechnungPdfErstellenPage /></Suspense>} />
                <Route path="rechnungs-pdf-erstellen/:id" element={<RechnungsPdfErstellenDetailPage />} />
                <Route path="admin" element={<AdminPage />} />
                <Route path="verwaltung/oeffentliche-seiten" element={<PublicPagesAdmin />} />
                {/* <custom:routes> */}
                <Route path="intents/jahresinspektion" element={<JahresinspektionIntent />} />
                <Route path="intents/rechnung-pdf" element={<RechnungPdfIntent />} />
                <Route path="intents/jahresinspektion-planen" element={<Suspense fallback={null}><JahresinspektionPlanenPage /></Suspense>} />
                <Route path="intents/rechnung-pdf-erstellen" element={<Suspense fallback={null}><RechnungPdfErstellenPage /></Suspense>} />
                {/* </custom:routes> */}
              </Route>
            </Routes>
          </ActionsProvider>
        </HashRouter>
      </ErrorBusProvider>
    </ErrorBoundary>
  );
}
