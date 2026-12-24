import type {
  BulkChange,
  BulkResultDTO,
  CategoryDTO,
  DocumentCreate,
  DeletedDocumentDTO,
  DocumentDTO,
  DocumentTypeDTO,
  DocumentUpdate,
  ListQuery,
  NameRepairReportDTO,
  BackupStatusDTO,
  RevisionDTO,
  FileVersionDTO,
  TagDTO,
  Role,
  UserDTO,
  UserPatch,
} from './types.js';

import { apiErrorFromBody } from './lib/apiError.js';
import { xhrUpload, type UploadOptions } from './lib/xhrUpload.js';

export { ApiClientError } from './lib/apiError.js';
export type { ApiErrorShape } from './lib/apiError.js';
export type { UploadProgress, UploadOptions } from './lib/xhrUpload.js';

const JSON_HEADERS = { 'Content-Type': 'application/json' } as const;

async function request<T>(input: RequestInfo, init?: RequestInit): Promise<T> {
  const doFetch = () => fetch(input, init);
  let res = await doFetch();
  if (res.status === 503) {
    const body = await res
      .clone()
      .json()
      .catch(() => null);
    if (body?.error?.code === 'DB_BUSY') {
      await new Promise((r) => setTimeout(r, 250));
      res = await doFetch();
    }
  }
  if (!res.ok) {
    const body: unknown = await res.json().catch(() => null);
    throw apiErrorFromBody(body, res.status, res.statusText);
  }
  return (await res.json()) as T;
}

async function requestVoid(input: RequestInfo, init?: RequestInit): Promise<void> {
  const res = await fetch(input, init);
  if (!res.ok) {
    const body: unknown = await res.json().catch(() => null);
    throw apiErrorFromBody(body, res.status, res.statusText);
  }
}

function buildQuery(q: Partial<ListQuery>): string {
  const sp = new URLSearchParams();
  if (q.type) sp.set('type', q.type);
  if (q.categoryId) sp.set('categoryId', q.categoryId);
  if (q.tagIds && q.tagIds.length > 0) {
    for (const id of q.tagIds) sp.append('tagIds', id);
  }
  if (q.tagMatch) sp.set('tagMatch', q.tagMatch);
  if (q.invoiceDateFrom) sp.set('invoiceDateFrom', q.invoiceDateFrom);
  if (q.invoiceDateTo) sp.set('invoiceDateTo', q.invoiceDateTo);
  if (q.uploadDateFrom) sp.set('uploadDateFrom', q.uploadDateFrom);
  if (q.uploadDateTo) sp.set('uploadDateTo', q.uploadDateTo);
  if (q.q) sp.set('q', q.q);
  if (q.shortNote) sp.set('shortNote', q.shortNote);
  if (q.page) sp.set('page', String(q.page));
  if (q.pageSize) sp.set('pageSize', String(q.pageSize));
  const s = sp.toString();
  return s ? `?${s}` : '';
}

export const api = {
  async upload(file: File, meta: DocumentCreate, opts: UploadOptions = {}): Promise<DocumentDTO> {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('metadata', JSON.stringify(meta));
    return xhrUpload<DocumentDTO>('/api/documents', fd, opts);
  },

  async list(q: Partial<ListQuery>) {
    return request<{ items: DocumentDTO[]; total: number; page: number; pageSize: number }>(
      `/api/documents${buildQuery(q)}`,
    );
  },

  async getById(id: string): Promise<DocumentDTO> {
    return request<DocumentDTO>(`/api/documents/${id}`);
  },

  async update(id: string, patch: DocumentUpdate): Promise<DocumentDTO> {
    return request<DocumentDTO>(`/api/documents/${id}`, {
      method: 'PATCH',
      headers: JSON_HEADERS,
      body: JSON.stringify(patch),
    });
  },

  async revisions(id: string): Promise<{ items: RevisionDTO[] }> {
    return request<{ items: RevisionDTO[] }>(`/api/documents/${id}/revisions`);
  },

  fileUrl(id: string, opts: { inline?: boolean } = {}): string {
    return `/api/documents/${id}/file${opts.inline ? '?inline=1' : ''}`;
  },

  /** Replaces the document's file; the old one is kept as an earlier version. */
  async replaceFile(id: string, file: File, opts: UploadOptions = {}): Promise<DocumentDTO> {
    const fd = new FormData();
    fd.append('file', file);
    return xhrUpload<DocumentDTO>(`/api/documents/${id}/file`, fd, opts);
  },

  async listVersions(id: string): Promise<{ items: FileVersionDTO[] }> {
    return request<{ items: FileVersionDTO[] }>(`/api/documents/${id}/versions`);
  },

  versionFileUrl(id: string, versionNo: number, opts: { inline?: boolean } = {}): string {
    return `/api/documents/${id}/versions/${versionNo}/file${opts.inline ? '?inline=1' : ''}`;
  },

  async remove(id: string): Promise<void> {
    return requestVoid(`/api/documents/${id}`, { method: 'DELETE' });
  },
};

export const authApi = {
  me(): Promise<{ user: UserDTO }> {
    return request('/api/auth/me');
  },
  signIn(username: string, password: string): Promise<{ user: UserDTO }> {
    return request('/api/auth/sign-in', {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({ username, password }),
    });
  },
  signOut(): Promise<void> {
    return requestVoid('/api/auth/sign-out', { method: 'POST' });
  },
  changePassword(currentPassword: string, newPassword: string): Promise<void> {
    return requestVoid('/api/auth/password', {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({ currentPassword, newPassword }),
    });
  },
};

export const usersApi = {
  list(): Promise<UserDTO[]> {
    return request('/api/users');
  },
  create(username: string, password: string, role: Role): Promise<UserDTO> {
    return request('/api/users', {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({ username, password, role }),
    });
  },
  update(id: string, patch: UserPatch): Promise<UserDTO> {
    return request(`/api/users/${id}`, {
      method: 'PATCH',
      headers: JSON_HEADERS,
      body: JSON.stringify(patch),
    });
  },
};

export const tagsApi = {
  list(q?: string): Promise<{ items: TagDTO[] }> {
    const qs = q ? `?q=${encodeURIComponent(q)}` : '';
    return request(`/api/tags${qs}`);
  },
  create(name: string): Promise<TagDTO> {
    return request('/api/tags', {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({ name }),
    });
  },
  rename(id: string, name: string): Promise<TagDTO> {
    return request(`/api/tags/${id}`, {
      method: 'PATCH',
      headers: JSON_HEADERS,
      body: JSON.stringify({ name }),
    });
  },
  remove(id: string): Promise<void> {
    return requestVoid(`/api/tags/${id}`, { method: 'DELETE' });
  },
};

interface CategoryCreateInput {
  name: string;
  sortOrder?: number;
}

interface CategoryPatchInput {
  name?: string;
  sortOrder?: number;
  disabledAt?: string | null;
  isRestricted?: boolean;
  memberIds?: string[];
}

export const categoriesApi = {
  list(includeDisabled = false): Promise<{ items: CategoryDTO[] }> {
    const qs = includeDisabled ? '?includeDisabled=true' : '';
    return request(`/api/categories${qs}`);
  },
  create(input: CategoryCreateInput): Promise<CategoryDTO> {
    return request('/api/categories', {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify(input),
    });
  },
  patch(id: string, patch: CategoryPatchInput): Promise<CategoryDTO> {
    return request(`/api/categories/${id}`, {
      method: 'PATCH',
      headers: JSON_HEADERS,
      body: JSON.stringify(patch),
    });
  },
  remove(id: string): Promise<void> {
    return requestVoid(`/api/categories/${id}`, { method: 'DELETE' });
  },
};

interface DocumentTypeCreateInput {
  id: string;
  label: string;
  requiresFinancial?: boolean;
  sortOrder?: number;
}

interface DocumentTypePatchInput {
  label?: string;
  sortOrder?: number;
  disabledAt?: string | null;
}

export const documentTypesApi = {
  list(includeDisabled = false): Promise<{ items: DocumentTypeDTO[] }> {
    const qs = includeDisabled ? '?includeDisabled=true' : '';
    return request(`/api/document-types${qs}`);
  },
  create(input: DocumentTypeCreateInput): Promise<DocumentTypeDTO> {
    return request('/api/document-types', {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify(input),
    });
  },
  patch(id: string, patch: DocumentTypePatchInput): Promise<DocumentTypeDTO> {
    return request(`/api/document-types/${id}`, {
      method: 'PATCH',
      headers: JSON_HEADERS,
      body: JSON.stringify(patch),
    });
  },
};

/** One change to several documents. */
export const bulkApi = {
  change(ids: string[], change: BulkChange['change']): Promise<BulkResultDTO> {
    return request('/api/bulk', {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({ ids, change }),
    });
  },
  zipUrl(ids: string[]): string {
    return `/api/bulk/zip?ids=${ids.join(',')}`;
  },
};

/** Deleted documents, which can be restored for 30 days. */
export const binApi = {
  list(): Promise<{ items: DeletedDocumentDTO[] }> {
    return request('/api/bin');
  },
  restore(id: string): Promise<DocumentDTO> {
    return request(`/api/bin/${id}/restore`, { method: 'POST' });
  },
  /** Removes the document and its files for good. */
  remove(id: string): Promise<void> {
    return requestVoid(`/api/bin/${id}`, { method: 'DELETE' });
  },
};

export const maintenanceApi = {
  backupStatus(): Promise<BackupStatusDTO> {
    return request('/api/maintenance/backup');
  },
  /** Starts a backup, which goes on after this resolves; follow it with backupStatus. */
  startBackup(): Promise<BackupStatusDTO> {
    return request('/api/maintenance/backup', { method: 'POST' });
  },
  sweepOrphans(): Promise<{ scanned: number; removed: number; bytesFreed: number }> {
    return request('/api/maintenance/orphans/sweep', { method: 'POST' });
  },
  /** Lists the garbled file names a repair would fix, without changing anything. */
  checkFileNames(): Promise<NameRepairReportDTO> {
    return request('/api/maintenance/file-names/repair?dryRun=1', { method: 'POST' });
  },
  /** Backs up the database, then fixes every garbled file name. */
  repairFileNames(): Promise<NameRepairReportDTO> {
    return request('/api/maintenance/file-names/repair', { method: 'POST' });
  },
};
