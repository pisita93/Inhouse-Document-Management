import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ChevronLeft,
  ChevronRight,
  FileSearch,
  FolderOpen,
  SlidersHorizontal,
  Upload,
} from 'lucide-react';
import { api, categoriesApi, tagsApi } from '../api.js';
import { PageHeader } from '../components/ui/PageHeader.js';
import { Button, buttonClass } from '../components/ui/Button.js';
import { EmptyState } from '../components/ui/EmptyState.js';
import { DebouncedInput } from '../components/DebouncedInput.js';
import { FilterSheet } from '../components/FilterSheet.js';
import { useDocumentTypes } from '../hooks/useDocumentTypes.js';
import { useDocumentTitle } from '../hooks/useDocumentTitle.js';
import {
  EMPTY_FILTERS,
  PAGE_SIZE,
  countActiveFilters,
  hasAnyFilter,
  parseFilters,
  rangeLabel,
  serializeFilters,
  toListQuery,
  type BrowseFilters,
} from '../lib/browseQuery.js';
import { errorMessage } from '../lib/errors.js';
import type { CategoryDTO, DocumentDTO, TagDTO } from '../types.js';
import { BackupNotice } from './browse/BackupNotice.js';
import { FilterPanel } from './browse/FilterPanel.js';
import { DocumentTable } from './browse/DocumentTable.js';
import { ActiveFilters } from './browse/ActiveFilters.js';
import './browse/browse.css';

interface ListState {
  items: DocumentDTO[];
  total: number;
  loaded: boolean;
}

export function BrowsePage() {
  useDocumentTitle('Documents');
  const [searchParams, setSearchParams] = useSearchParams();
  const filters = useMemo(() => parseFilters(searchParams), [searchParams]);
  const queryKey = serializeFilters(filters).toString();

  const { all: types, labelFor } = useDocumentTypes();
  const [categories, setCategories] = useState<CategoryDTO[]>([]);
  const [tags, setTags] = useState<TagDTO[] | null>(null);
  const [list, setList] = useState<ListState>({ items: [], total: 0, loaded: false });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);

  useEffect(() => {
    categoriesApi
      .list()
      .then((r) => setCategories(r.items))
      .catch(() => setCategories([]));
    tagsApi
      .list()
      .then((r) => setTags(r.items))
      .catch(() => setTags([]));
  }, []);

  const tagIdByName = useMemo(() => new Map((tags ?? []).map((t) => [t.name, t.id])), [tags]);
  const waitingForTags = filters.tags.length > 0 && tags === null;

  useEffect(() => {
    if (waitingForTags) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    api
      .list(toListQuery(filters, tagIdByName))
      .then((res) => !cancelled && setList({ items: res.items, total: res.total, loaded: true }))
      .catch((e) => !cancelled && setError(errorMessage(e)))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
    // queryKey captures every filter value; filters itself is a new object per render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queryKey, tagIdByName, waitingForTags]);

  const update = useCallback(
    (patch: Partial<BrowseFilters>) => {
      const next = { ...filters, ...patch, page: patch.page ?? 1 };
      setSearchParams(serializeFilters(next), { replace: patch.page === undefined });
    },
    [filters, setSearchParams],
  );
  const clearAll = () => setSearchParams(serializeFilters({ ...EMPTY_FILTERS, q: filters.q }));

  const activeCount = countActiveFilters(filters);
  const lastPage = Math.max(1, Math.ceil(list.total / PAGE_SIZE));
  const panelProps = { filters, onChange: update, types, categories };

  return (
    <>
      <PageHeader
        title="Documents"
        meta={list.loaded ? `${list.total} ${list.total === 1 ? 'document' : 'documents'}` : ' '}
        actions={
          <Button
            className="browse-filters-trigger"
            icon={<SlidersHorizontal size={16} aria-hidden />}
            onClick={() => setSheetOpen(true)}
          >
            Filters{activeCount > 0 ? ` (${activeCount})` : ''}
          </Button>
        }
      >
        <DebouncedInput
          search
          aria-label="Search documents"
          placeholder="Search names, notes, tags and more"
          value={filters.q}
          onCommit={(q) => update({ q })}
        />
      </PageHeader>

      <div className="dms-page browse-layout">
        <BackupNotice />
        <aside className="browse-sidebar" aria-label="Filters">
          <h2 className="dms-section-title">Filters</h2>
          <FilterPanel idPrefix="filter" {...panelProps} />
        </aside>

        <FilterSheet
          open={sheetOpen}
          onClose={() => setSheetOpen(false)}
          footer={
            <Button
              variant="primary"
              className="browse-sheet-done"
              onClick={() => setSheetOpen(false)}
            >
              Show {list.total} results
            </Button>
          }
        >
          <FilterPanel idPrefix="sheet-filter" {...panelProps} />
        </FilterSheet>

        <section className="browse-results" aria-labelledby="results-heading">
          <h2 id="results-heading" className="dms-visually-hidden">
            Results
          </h2>
          <ActiveFilters
            filters={filters}
            labelFor={labelFor}
            categories={categories}
            onChange={update}
            onClearAll={clearAll}
          />

          {error && (
            <p role="alert" className="dms-alert dms-alert--danger">
              {error}
            </p>
          )}

          <div className="dms-card browse-results__card">
            {!list.loaded && !error && (
              <p className="browse-results__loading dms-muted" role="status">
                Loading documents…
              </p>
            )}
            {list.loaded && list.items.length === 0 && !hasAnyFilter(filters) && (
              <EmptyState
                icon={<FolderOpen size={32} strokeWidth={1.5} />}
                title="No documents yet"
                action={
                  <Link to="/upload" className={buttonClass('primary')}>
                    <Upload size={16} aria-hidden />
                    Upload a document
                  </Link>
                }
              >
                Uploaded invoices, contracts, scans and recordings will be listed here.
              </EmptyState>
            )}
            {list.loaded && list.items.length === 0 && hasAnyFilter(filters) && (
              <EmptyState
                icon={<FileSearch size={32} strokeWidth={1.5} />}
                title="No documents match"
                action={
                  <Button onClick={() => setSearchParams(new URLSearchParams())}>
                    Clear search and filters
                  </Button>
                }
              >
                Try a shorter search term or remove a filter.
              </EmptyState>
            )}
            {list.items.length > 0 && (
              <DocumentTable items={list.items} labelFor={labelFor} busy={loading} />
            )}
          </div>

          {list.total > PAGE_SIZE && (
            <nav className="browse-pager" aria-label="Pagination">
              <span className="dms-muted">{rangeLabel(filters.page, list.total)}</span>
              <Button
                iconOnly
                size="sm"
                icon={<ChevronLeft size={16} aria-hidden />}
                aria-label="Previous page"
                disabled={filters.page <= 1}
                onClick={() => update({ page: filters.page - 1 })}
              />
              <Button
                iconOnly
                size="sm"
                icon={<ChevronRight size={16} aria-hidden />}
                aria-label="Next page"
                disabled={filters.page >= lastPage}
                onClick={() => update({ page: filters.page + 1 })}
              />
            </nav>
          )}
        </section>
      </div>
    </>
  );
}
