import { Navigate, Route, Routes } from 'react-router-dom';
import { Shell } from './components/shell';
import { OverviewPage } from './pages/overview';
import { MemoriesPage } from './pages/memories';
import { MemoryDetailPage } from './pages/memory-detail';
import { ReviewPage } from './pages/review';
import { CandidatesPage } from './pages/candidates';
import { GardenPage } from './pages/garden';
import { SearchPage } from './pages/search';
import { ContextPage } from './pages/context';
import { PacksPage } from './pages/packs';
import { ProjectsPage } from './pages/projects';
import { AuditPage } from './pages/audit';
import { SystemPage } from './pages/system';
import { MemoryEditorPage } from './pages/memory-editor';

export function App() {
  return (
    <Routes>
      <Route element={<Shell />}>
        <Route index element={<OverviewPage />} />
        <Route path="memories" element={<MemoriesPage />} />
        <Route path="memories/new" element={<MemoryEditorPage />} />
        <Route path="memories/:id" element={<MemoryDetailPage />} />
        <Route path="memories/:id/edit" element={<MemoryEditorPage />} />
        <Route path="review" element={<ReviewPage />} />
        <Route path="candidates" element={<CandidatesPage />} />
        <Route path="garden" element={<GardenPage />} />
        <Route path="search" element={<SearchPage />} />
        <Route path="context" element={<ContextPage />} />
        <Route path="packs" element={<PacksPage />} />
        <Route path="projects" element={<ProjectsPage />} />
        <Route path="audit" element={<AuditPage />} />
        <Route path="system/*" element={<SystemPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
