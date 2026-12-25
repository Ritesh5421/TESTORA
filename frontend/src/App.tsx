import { lazy } from 'react';
import { Route, Routes } from 'react-router-dom';
import Layout from './components/Layout.js';

const AnalyticsPage = lazy(() => import('./pages/AnalyticsPage.js'));
const DashboardPage = lazy(() => import('./pages/DashboardPage.js'));
const NewProjectPage = lazy(() => import('./pages/NewProjectPage.js'));
const NotFoundPage = lazy(() => import('./pages/NotFoundPage.js'));
const ProjectPage = lazy(() => import('./pages/ProjectPage.js'));
const ProjectsPage = lazy(() => import('./pages/ProjectsPage.js'));
const RunPage = lazy(() => import('./pages/RunPage.js'));
const SettingsPage = lazy(() => import('./pages/SettingsPage.js'));

export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<DashboardPage />} />
        <Route path="projects" element={<ProjectsPage />} />
        <Route path="projects/new" element={<NewProjectPage />} />
        <Route path="projects/:projectId" element={<ProjectPage />} />
        <Route path="runs/:runId" element={<RunPage />} />
        <Route path="analytics" element={<AnalyticsPage />} />
        <Route path="settings" element={<SettingsPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
