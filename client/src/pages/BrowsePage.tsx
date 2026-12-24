import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import { useSelection } from '../hooks/useSelection.js';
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
import { bulkMessage, type BulkKind } from '../lib/bulkMessages.js';
import { useAuth } from '../auth/AuthProvider.js';
import { errorMessage } from '../lib/errors.js';
import type { BulkResultDTO, CategoryDTO, DocumentDTO, TagDTO } from '../types.js';
import { BackupNotice } from './browse/BackupNotice.js';
import { BulkDialog } from './browse/BulkDialogs.js';
import { CategoryStrip } from './browse/CategoryStrip.js';
import { FilterBar } from './browse/FilterBar.js';
import { FilterPanel } from './browse/FilterPanel.js';
import { DocumentTable } from './browse/DocumentTable.js';
import { ActiveFilters } from './browse/ActiveFilters.js';
import { SelectionBar } from './browse/SelectionBar.js';
import { TableSkeleton } from './browse/TableSkeleton.js';
import './browse/browse.css';

interface ListState {
  items: DocumentDTO[];
  total: number;
  loaded: boolean;
}

/** What the last change to several documents did. Shown until the search or a filter changes. */
interface Notice {
  text: string;
  isOk: boolean;
  filterKey: string;
}

export function BrowsePage() {
  useDocumentTitle('Documents');
  const { isAdmin } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const filters = useMemo(() => parseFilters(searchParams), [searchParams]);
  const queryKey = serializeFilters(filters).toString();
  const filterKey = serializeFilters({ ...filters, page: 1 }).toString();

  const { all: types, labelFor } = useDocumentTypes();
  const [categories, setCategories] = useState<CategoryDTO[]>([]);
  /** Loaded for the tags in the filter, and again when that has one that isn't among them. */
  const [tags, setTags] = useState<{ items: TagDTO[]; loadedFor: string }>({
    items: [],
    loadedFor: '',
  });
  const [list, setList] = useState<ListState>({ items: [], total: 0, loaded: false });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  /** Goes up to load the same page again. */
  const [reloads, setReloads] = useState(0);
  const selection = useSelection(filterKey);
  const [asking, setAsking] = useState<BulkKind | null>(null);
  const [lastNotice, setNotice] = useState<Notice | null>(null);
  const notice = lastNotice?.filterKey === filterKey ? lastNotice : null;
  const noticeRef = useRef<HTMLParagraphElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    categoriesApi
      .list()
      .then((r) => setCategories(r.items))
      .catch(() => setCategories([]));
  }, []);

  // The button that asked for the change may be gone, and the message can be out of view.
  useEffect(() => {
    if (lastNotice) noticeRef.current?.focus();
  }, [lastNotice]);

  const tagIdByName = useMemo(() => new Map(tags.items.map((t) => [t.name, t.id])), [tags]);
  const tagKey = filters.tags.join('\n');
  const waitingForTags =
    tags.loadedFor !== tagKey && filters.tags.some((name) => !tagIdByName.has(name));

  useEffect(() => {
    if (!waitingForTags) return;
    let cancelled = false;
    setError(null);
    tagsApi
      .list()
      .then(({ items }) => !cancelled && setTags({ items, loadedFor: tagKey }))
      .catch((e) => !cancelled && setError(errorMessage(e)));
    return () => {
      cancelled = true;
    };
  }, [waitingForTags, tagKey]);

  useEffect(() => {
    if (waitingForTags) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    api
      .list(toListQuery(filters, tagIdByName))
      .then((res) => {
        if (cancelled) return;
        if (res.items.length === 0 && res.total > 0) {
          // Everything on the last page was deleted.
          const page = Math.ceil(res.total / PAGE_SIZE);
          setSearchParams(serializeFilters({ ...filters, page }), { replace: true });
          return;
        }
        setList({ items: res.items, total: res.total, loaded: true });
      })
      .catch((e) => !cancelled && setError(errorMessage(e)))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
    // queryKey captures every filter value; filters itself is a new object per render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queryKey, tagIdByName, waitingForTags, reloads]);

  const update = useCallback(
    (patch: Partial<BrowseFilters>) => {
      const next = { ...filters, ...patch, page: patch.page ?? 1 };
      setSearchParams(serializeFilters(next), { replace: patch.page === undefined });
    },
    [filters, setSearchParams],
  );
  const clearAll = () => setSearchParams(serializeFilters({ ...EMPTY_FILTERS, q: filters.q }));

  function onChanged(kind: BulkKind, result: BulkResultDTO) {
    setAsking(null);
    setNotice({
      text: bulkMessage(kind, result, selection.chosen),
      isOk: result.done > 0,
      filterKey,
    });
    selection.keepOnly(result.skipped.filter((s) => s.reason !== 'GONE').map((s) => s.id));
    setReloads((n) => n + 1);
  }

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
        <CategoryStrip categories={categories} categoryId={filters.categoryId} />
        <FilterBar idPrefix="filter" {...panelProps} onMore={() => setSheetOpen(true)} />
      </PageHeader>

      <div className="dms-page browse-layout">
        {isAdmin && <BackupNotice />}

        <FilterSheet
          open={sheetOpen}
          onClose={() => setSheetOpen(false)}
          footer={
            <Button
              variant="primary"
              className="browse-sheet-done"
              onClick={() => setSheetOpen(false)}
            >
              Show {list.total} {list.total === 1 ? 'result' : 'results'}
            </Button>
          }
        >
          <FilterPanel idPrefix="sheet-filter" {...panelProps} />
        </FilterSheet>

        <section className="browse-results" aria-labelledby="results-heading">
          <h2 id="results-heading" ref={headingRef} tabIndex={-1} className="dms-visually-hidden">
            Results
          </h2>
          <ActiveFilters
            filters={filters}
            labelFor={labelFor}
            categories={categories}
            onChange={update}
            onClearAll={clearAll}
          />

          {notice && (
            <p
              ref={noticeRef}
              role="status"
              tabIndex={-1}
              className={`dms-alert dms-alert--${notice.isOk ? 'ok' : 'danger'}`}
            >
              {notice.text}
            </p>
          )}

          {error && (
            <p role="alert" className="dms-alert dms-alert--danger">
              {error}
            </p>
          )}

          <div className="dms-card browse-results__card">
            {!list.loaded && !error && <TableSkeleton />}
            {list.loaded && list.items.length === 0 && !hasAnyFilter(filters) && (
              <EmptyState
                icon={<FolderOpen size={32} strokeWidth={1.5} />}
                title="No documents yet"
                action={
                  <Link to="/upload" className={buttonClass()}>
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
              <DocumentTable
                items={list.items}
                labelFor={labelFor}
                busy={loading}
                selection={selection}
              />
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

          {selection.chosen.size > 0 && (
            <SelectionBar
              selection={selection}
              onAction={(kind) => {
                setNotice(null);
                setAsking(kind);
              }}
              onClear={() => {
                selection.clear();
                headingRef.current?.focus({ preventScroll: true });
              }}
            />
          )}
        </section>
      </div>

      {asking && (
        <BulkDialog
          kind={asking}
          ids={[...selection.chosen.keys()]}
          categories={categories}
          hasRestricted={selection.hasRestricted}
          onDone={(result) => onChanged(asking, result)}
          onClose={() => setAsking(null)}
        />
      )}
    </>
  );
}
