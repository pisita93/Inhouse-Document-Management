import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthProvider.js';
import { PageHeader } from '../components/ui/PageHeader.js';
import { Tabs, panelId, tabId, type TabItem } from '../components/ui/Tabs.js';
import { useDocumentTitle } from '../hooks/useDocumentTitle.js';
import { DocumentTypesTab } from './settings/DocumentTypesTab.js';
import { CategoriesTab } from './settings/CategoriesTab.js';
import { TagsTab } from './settings/TagsTab.js';
import { MaintenanceTab } from './settings/MaintenanceTab.js';
import { RecycleBinTab } from './settings/RecycleBinTab.js';
import { AccountsTab } from './settings/AccountsTab.js';
import './settings/settings.css';

type Tab = 'document-types' | 'categories' | 'tags' | 'maintenance' | 'recycle-bin' | 'accounts';

const TABS: TabItem<Tab>[] = [
  { id: 'document-types', label: 'Document types' },
  { id: 'categories', label: 'Categories' },
  { id: 'tags', label: 'Tags' },
  { id: 'maintenance', label: 'Maintenance' },
  { id: 'recycle-bin', label: 'Recycle bin' },
  { id: 'accounts', label: 'Accounts' },
];
const MEMBER_TABS = TABS.filter((t) => t.id === 'recycle-bin' || t.id === 'accounts');

export function SettingsPage() {
  const { tab: param } = useParams();
  const navigate = useNavigate();
  const { isAdmin } = useAuth();
  const tabs = isAdmin ? TABS : MEMBER_TABS;
  const named = tabs.find((t) => t.id === param);
  const first = tabs[0]!;
  const { id: tab, label } = named ?? first;
  useDocumentTitle(`${label} · Settings`);

  if (param !== undefined && !named) return <Navigate to="/settings" replace />;

  return (
    <>
      <PageHeader title="Settings">
        <Tabs
          items={tabs}
          value={tab}
          label="Settings sections"
          onChange={(next) => navigate(next === first.id ? '/settings' : `/settings/${next}`)}
        />
      </PageHeader>
      <section
        className="dms-page"
        role="tabpanel"
        id={panelId(tab)}
        aria-labelledby={tabId(tab)}
        tabIndex={0}
      >
        {tab === 'document-types' && <DocumentTypesTab />}
        {tab === 'categories' && <CategoriesTab />}
        {tab === 'tags' && <TagsTab />}
        {tab === 'maintenance' && <MaintenanceTab />}
        {tab === 'recycle-bin' && <RecycleBinTab />}
        {tab === 'accounts' && <AccountsTab />}
      </section>
    </>
  );
}
