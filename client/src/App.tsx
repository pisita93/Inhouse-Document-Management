import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { UploadPage } from './pages/UploadPage.js';
import { BrowsePage } from './pages/BrowsePage.js';
import { DocumentDetailPage } from './pages/DocumentDetailPage.js';
import { SettingsPage } from './pages/SettingsPage.js';
import { NotFoundPage } from './pages/NotFoundPage.js';
import { AppBar } from './components/AppBar.js';
import { useAuth } from './auth/AuthProvider.js';
import { SignInPage } from './pages/SignInPage.js';

/** Old /browse links keep working, filters included. */
function BrowseRedirect() {
  const { search } = useLocation();
  return <Navigate to={{ pathname: '/', search }} replace />;
}

export function App() {
  const { user, isLoading } = useAuth();
  if (isLoading) return <main />;
  if (!user) return <SignInPage />;

  return (
    <>
      <a href="#main" className="dms-skip-link">
        Skip to content
      </a>
      <AppBar />
      <main id="main" tabIndex={-1}>
        <Routes>
          <Route path="/" element={<BrowsePage />} />
          <Route path="/browse" element={<BrowseRedirect />} />
          <Route path="/upload" element={<UploadPage />} />
          <Route path="/documents/:id" element={<DocumentDetailPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="/settings/:tab" element={<SettingsPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </main>
    </>
  );
}
