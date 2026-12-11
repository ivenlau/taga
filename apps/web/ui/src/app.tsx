import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { Spin } from 'antd';
import { Shell } from './components/shell';

// 路由级代码分割：每个页面独立 chunk，首屏只加载外壳与当前页。
const OverviewPage = lazy(() => import('./pages/overview').then((m) => ({ default: m.OverviewPage })));
const MemoriesPage = lazy(() => import('./pages/memories').then((m) => ({ default: m.MemoriesPage })));
const MemoryDetailPage = lazy(() => import('./pages/memory-detail').then((m) => ({ default: m.MemoryDetailPage })));
const MemoryEditorPage = lazy(() => import('./pages/memory-editor').then((m) => ({ default: m.MemoryEditorPage })));
const ReviewPage = lazy(() => import('./pages/review').then((m) => ({ default: m.ReviewPage })));
const CandidatesPage = lazy(() => import('./pages/candidates').then((m) => ({ default: m.CandidatesPage })));
const GardenPage = lazy(() => import('./pages/garden').then((m) => ({ default: m.GardenPage })));
const SearchPage = lazy(() => import('./pages/search').then((m) => ({ default: m.SearchPage })));
const ContextPage = lazy(() => import('./pages/context').then((m) => ({ default: m.ContextPage })));
const PacksPage = lazy(() => import('./pages/packs').then((m) => ({ default: m.PacksPage })));
const ProjectsPage = lazy(() => import('./pages/projects').then((m) => ({ default: m.ProjectsPage })));
const AuditPage = lazy(() => import('./pages/audit').then((m) => ({ default: m.AuditPage })));
const SystemPage = lazy(() => import('./pages/system').then((m) => ({ default: m.SystemPage })));

function PageFallback() {
  return <div style={{ display: 'flex', justifyContent: 'center', padding: 80 }}><Spin size="large" /></div>;
}

export function App() {
  return (
    <Routes>
      <Route element={<Shell />}>
        <Route index element={<Suspense fallback={<PageFallback />}><OverviewPage /></Suspense>} />
        <Route path="memories" element={<Suspense fallback={<PageFallback />}><MemoriesPage /></Suspense>} />
        <Route path="memories/new" element={<Suspense fallback={<PageFallback />}><MemoryEditorPage /></Suspense>} />
        <Route path="memories/:id" element={<Suspense fallback={<PageFallback />}><MemoryDetailPage /></Suspense>} />
        <Route path="memories/:id/edit" element={<Suspense fallback={<PageFallback />}><MemoryEditorPage /></Suspense>} />
        <Route path="review" element={<Suspense fallback={<PageFallback />}><ReviewPage /></Suspense>} />
        <Route path="candidates" element={<Suspense fallback={<PageFallback />}><CandidatesPage /></Suspense>} />
        <Route path="garden" element={<Suspense fallback={<PageFallback />}><GardenPage /></Suspense>} />
        <Route path="search" element={<Suspense fallback={<PageFallback />}><SearchPage /></Suspense>} />
        <Route path="context" element={<Suspense fallback={<PageFallback />}><ContextPage /></Suspense>} />
        <Route path="packs" element={<Suspense fallback={<PageFallback />}><PacksPage /></Suspense>} />
        <Route path="projects" element={<Suspense fallback={<PageFallback />}><ProjectsPage /></Suspense>} />
        <Route path="audit" element={<Suspense fallback={<PageFallback />}><AuditPage /></Suspense>} />
        <Route path="system/*" element={<Suspense fallback={<PageFallback />}><SystemPage /></Suspense>} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
