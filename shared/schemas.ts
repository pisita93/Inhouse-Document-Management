import { z } from 'zod';
import { tidyText } from './text.js';

export const DOCUMENT_TYPES = [
  'invoice',
  'receipt',
  'quotation',
  'contract',
  'policy',
  'hr_document',
  'meeting_minutes',
  'report',
  'certificate',
  'other',
] as const;
export type DocumentType = (typeof DOCUMENT_TYPES)[number];

export const CURRENCIES = ['THB', 'USD', 'EUR', 'JPY', 'CNY'] as const;
export type Currency = (typeof CURRENCIES)[number];

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'must be YYYY-MM-DD');

export const DocumentTypeIdSchema = z
  .string()
  .regex(/^[a-z][a-z0-9_]{0,39}$/, 'snake_case, 1-40 chars');

export const TagNameSchema = z
  .string()
  .transform(tidyText)
  .pipe(
    z
      .string()
      .trim()
      .toLowerCase()
      .min(1)
      .max(40)
      .regex(/^[\p{L}\p{N}][\p{L}\p{M}\p{N} _-]*$/u, 'letters, digits, space, _, - only'),
  );

/** How many tags a document can have. */
export const MAX_TAGS = 20;

export const DocumentCreateSchema = z.object({
  documentName: z.string().min(1).max(200),
  type: DocumentTypeIdSchema,
  categoryId: z.string().uuid().nullish(),
  tagNames: z.array(TagNameSchema).max(MAX_TAGS).optional(),
  invoiceDate: isoDate.optional(),
  amount: z.number().int().nonnegative().optional(),
  currency: z.enum(CURRENCIES).optional(),
  shortNote: z.string().max(30).optional(),
  note: z.string().max(2000).optional(),
  /** Store the file even if another document has it already. Not saved. */
  allowDuplicate: z.boolean().optional(),
});
export type DocumentCreate = z.infer<typeof DocumentCreateSchema>;

export const DocumentUpdateSchema = z.object({
  documentName: z.string().min(1).max(200).optional(),
  type: DocumentTypeIdSchema.optional(),
  categoryId: z.string().uuid().nullish(),
  tagNames: z.array(TagNameSchema).max(MAX_TAGS).optional(),
  documentDate: isoDate.optional(),
  invoiceDate: isoDate.nullish(),
  amount: z.number().int().nonnegative().nullish(),
  currency: z.enum(CURRENCIES).nullish(),
  shortNote: z.string().max(30).nullish(),
  note: z.string().max(2000).nullish(),
});
export type DocumentUpdate = z.infer<typeof DocumentUpdateSchema>;

export const DocumentDTOSchema = z.object({
  id: z.string().uuid(),
  documentName: z.string(),
  type: DocumentTypeIdSchema,
  category: z
    .object({ id: z.string().uuid(), name: z.string(), isRestricted: z.boolean() })
    .nullable(),
  tags: z.array(z.object({ id: z.string().uuid(), name: z.string() })),
  documentDate: isoDate,
  invoiceDate: isoDate.nullable(),
  amount: z.number().int().nonnegative().nullable(),
  currency: z.enum(CURRENCIES).nullable(),
  shortNote: z.string().optional(),
  note: z.string().optional(),
  filename: z.string(),
  originalName: z.string(),
  mimeType: z.string(),
  sizeBytes: z.number().int().nonnegative(),
  createdAt: z.string(),
});
export type DocumentDTO = z.infer<typeof DocumentDTOSchema>;

export const RevisionDTOSchema = z.object({
  id: z.string(),
  documentId: z.string().uuid(),
  field: z.string(),
  oldValue: z.string().nullable(),
  newValue: z.string().nullable(),
  changedBy: z.string().nullable(),
  changedByName: z.string().nullable(),
  changedAt: z.string(),
});
export type RevisionDTO = z.infer<typeof RevisionDTOSchema>;

export const FileVersionDTOSchema = z.object({
  versionNo: z.number().int().min(1),
  originalName: z.string(),
  mimeType: z.string(),
  sizeBytes: z.number().int().nonnegative(),
  uploadedAt: z.string(),
  isCurrent: z.boolean(),
});
export type FileVersionDTO = z.infer<typeof FileVersionDTOSchema>;

export const ListQuerySchema = z.object({
  type: DocumentTypeIdSchema.optional(),
  categoryId: z.string().uuid().optional(),
  tagIds: z.array(z.string().uuid()).max(20).optional(),
  tagMatch: z.enum(['all', 'any']).default('all'),
  invoiceDateFrom: isoDate.optional(),
  invoiceDateTo: isoDate.optional(),
  uploadDateFrom: isoDate.optional(),
  uploadDateTo: isoDate.optional(),
  q: z.string().min(1).max(200).optional(),
  shortNote: z.string().min(1).max(60).optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(100).default(20),
});
export type ListQuery = z.infer<typeof ListQuerySchema>;

/** How many documents can be changed or downloaded together. */
export const BULK_MAX = 100;
export const BulkIdsSchema = z.array(z.string().uuid()).min(1).max(BULK_MAX);

export const BulkChangeSchema = z.object({
  ids: BulkIdsSchema,
  change: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('category'), categoryId: z.string().uuid().nullable() }),
    z.object({ kind: z.literal('addTags'), tagNames: z.array(TagNameSchema).min(1).max(MAX_TAGS) }),
    z.object({ kind: z.literal('delete') }),
  ]),
});
export type BulkChange = z.infer<typeof BulkChangeSchema>;

export const BulkResultDTOSchema = z.object({
  done: z.number().int().nonnegative(),
  skipped: z.array(z.object({ id: z.string(), reason: z.enum(['GONE', 'TOO_MANY_TAGS']) })),
});
export type BulkResultDTO = z.infer<typeof BulkResultDTOSchema>;

export const ErrorEnvelopeSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    fields: z.record(z.string()).optional(),
  }),
});
export type ErrorEnvelope = z.infer<typeof ErrorEnvelopeSchema>;

export const DocumentTypeLabelSchema = z.string().trim().min(1).max(60);

export const DocumentTypeDTOSchema = z.object({
  id: DocumentTypeIdSchema,
  label: DocumentTypeLabelSchema,
  requiresFinancial: z.boolean(),
  sortOrder: z.number().int(),
  disabledAt: z.string().nullable(),
  createdAt: z.string(),
});
export type DocumentTypeDTO = z.infer<typeof DocumentTypeDTOSchema>;

export const DocumentTypeCreateSchema = z.object({
  id: DocumentTypeIdSchema,
  label: DocumentTypeLabelSchema,
  requiresFinancial: z.boolean().default(false),
  sortOrder: z.number().int().default(0),
});
export type DocumentTypeCreate = z.infer<typeof DocumentTypeCreateSchema>;

export const DocumentTypePatchSchema = z
  .object({
    label: DocumentTypeLabelSchema.optional(),
    sortOrder: z.number().int().optional(),
    disabledAt: z.string().nullable().optional(),
    requiresFinancial: z.unknown().optional(),
  })
  .refine((v) => v.requiresFinancial === undefined, {
    message: 'requires_financial is immutable',
    path: ['requiresFinancial'],
  });
export type DocumentTypePatch = z.infer<typeof DocumentTypePatchSchema>;

export const CategoryNameSchema = z.string().trim().min(1).max(60);

export const CategoryDTOSchema = z.object({
  id: z.string().uuid(),
  name: CategoryNameSchema,
  sortOrder: z.number().int(),
  disabledAt: z.string().nullable(),
  createdAt: z.string(),
  /** Only admins and the people on its list know of it and its documents. */
  isRestricted: z.boolean(),
  /** For admins only: the members on the list. */
  memberIds: z.array(z.string()).optional(),
  /** For admins only. Counts the recycle bin too. */
  documentCount: z.number().int().nonnegative().optional(),
});
export type CategoryDTO = z.infer<typeof CategoryDTOSchema>;

export const CategoryCreateSchema = z.object({
  name: CategoryNameSchema,
  sortOrder: z.number().int().default(0),
});
export type CategoryCreate = z.infer<typeof CategoryCreateSchema>;

export const CategoryPatchSchema = z.object({
  name: CategoryNameSchema.optional(),
  sortOrder: z.number().int().optional(),
  disabledAt: z.string().nullable().optional(),
  isRestricted: z.boolean().optional(),
  /** Replaces the whole list. Empty means admins only. */
  memberIds: z.array(z.string().uuid()).max(200).optional(),
});
export type CategoryPatch = z.infer<typeof CategoryPatchSchema>;

export const TagDTOSchema = z.object({
  id: z.string().uuid(),
  name: TagNameSchema,
  createdAt: z.string(),
  // populated only by the list endpoint; not present on POST/PATCH responses
  usageCount: z.number().int().nonnegative().optional(),
});
export type TagDTO = z.infer<typeof TagDTOSchema>;

export const TagCreateSchema = z.object({ name: TagNameSchema });
export type TagCreate = z.infer<typeof TagCreateSchema>;

export const TagPatchSchema = z.object({ name: TagNameSchema });
export type TagPatch = z.infer<typeof TagPatchSchema>;

/** A document in the recycle bin. */
export const DeletedDocumentDTOSchema = z.object({
  id: z.string().uuid(),
  documentName: z.string(),
  mimeType: z.string(),
  deletedAt: z.string(),
  deletedByName: z.string().nullable(),
  /** When it is removed for good. */
  expiresAt: z.string(),
});
export type DeletedDocumentDTO = z.infer<typeof DeletedDocumentDTOSchema>;

export const NameRepairDTOSchema = z.object({
  table: z.enum(['documents', 'document_file_versions', 'document_revisions']),
  column: z.enum(['original_name', 'old_value', 'new_value']),
  rowId: z.string(),
  documentId: z.string(),
  before: z.string(),
  after: z.string(),
});
export type NameRepairDTO = z.infer<typeof NameRepairDTOSchema>;

export const NameRepairReportDTOSchema = z.object({
  scanned: z.number().int().nonnegative(), // values examined
  repairCount: z.number().int().nonnegative(), // all repairs found (or made)
  repairs: z.array(NameRepairDTOSchema), // the first REPAIR_LIST_LIMIT of them
  applied: z.boolean(),
  backupFile: z.string().nullable(),
});
export type NameRepairReportDTO = z.infer<typeof NameRepairReportDTOSchema>;

export const UsernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(1)
  .max(40)
  .regex(/^[a-z0-9._-]+$/);
export const PasswordSchema = z.string().min(8).max(200);
/** An admin manages the app and sees everything; a member works with documents. */
export const RoleSchema = z.enum(['admin', 'member']);
export type Role = z.infer<typeof RoleSchema>;
export const UserDTOSchema = z.object({
  id: z.string().uuid(),
  username: z.string(),
  role: RoleSchema,
  disabled: z.boolean(),
  createdAt: z.string(),
});
export type UserDTO = z.infer<typeof UserDTOSchema>;

export const SignInSchema = z.object({
  username: z.string().trim().toLowerCase().min(1).max(40),
  password: z.string().min(1).max(200),
});
export type SignIn = z.infer<typeof SignInSchema>;

export const PasswordChangeSchema = z.object({
  currentPassword: z.string().min(1).max(200),
  newPassword: PasswordSchema,
});
export type PasswordChange = z.infer<typeof PasswordChangeSchema>;

export const UserCreateSchema = z.object({
  username: UsernameSchema,
  password: PasswordSchema,
  role: RoleSchema.default('member'),
});
export type UserCreate = z.infer<typeof UserCreateSchema>;

export const UserPatchSchema = z
  .object({
    disabled: z.boolean().optional(),
    password: PasswordSchema.optional(),
    role: RoleSchema.optional(),
  })
  .refine((p) => Object.values(p).some((v) => v !== undefined), 'nothing to change');
export type UserPatch = z.infer<typeof UserPatchSchema>;

export const BackupErrorCodeSchema = z.enum([
  'NO_SPACE',
  'DATABASE_DAMAGED',
  'FOLDER_UNAVAILABLE',
  'FAILED',
]);
export type BackupErrorCode = z.infer<typeof BackupErrorCodeSchema>;

export const BackupStatusDTOSchema = z.object({
  configured: z.boolean(),
  running: z.boolean(),
  overdue: z.boolean(),
  lastSuccessAt: z.string().nullable(),
  fileCount: z.number(), // files in the last good backup
  totalBytes: z.number(),
  missingFiles: z.number(), // files the DMS lists but no longer has
  lastError: z
    .object({ code: BackupErrorCodeSchema, neededBytes: z.number().optional() })
    .nullable(),
});
export type BackupStatusDTO = z.infer<typeof BackupStatusDTOSchema>;
