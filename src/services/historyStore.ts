import type {
  AnalysisFinding,
  AnalysisHistoryRecord,
  AnalysisReport,
  FindingSeverity,
  HistoryAnalysisSource,
  SeverityCounts,
  SupportedLanguageId,
} from '../types/codeguard.ts'

export const HISTORY_DB_NAME = 'bugfix-history-db'
export const HISTORY_DB_VERSION = 1
export const HISTORY_STORE_NAME = 'analyses'

export interface IndexedDBRequestLike<T = unknown> {
  result: T
  onsuccess: ((ev: unknown) => void) | null
  onerror: ((ev: unknown) => void) | null
}

export interface IndexedDBObjectStoreLike {
  createIndex(name: string, keyPath: string, options?: { unique?: boolean }): unknown
  put(value: unknown): IndexedDBRequestLike<unknown>
  get(key: string): IndexedDBRequestLike<unknown>
  getAll(): IndexedDBRequestLike<unknown[]>
  delete(key: string): IndexedDBRequestLike<unknown>
  clear(): IndexedDBRequestLike<unknown>
}

export interface IndexedDBTransactionLike {
  onerror: ((ev: unknown) => void) | null
  objectStore(name: string): IndexedDBObjectStoreLike
}

export interface IndexedDBDatabaseLike {
  objectStoreNames: { contains(name: string): boolean }
  createObjectStore(name: string, options: { keyPath: string }): IndexedDBObjectStoreLike
  transaction(name: string, mode: 'readonly' | 'readwrite'): IndexedDBTransactionLike
  close(): void
}

export interface IndexedDBOpenRequestLike {
  result: IndexedDBDatabaseLike
  onupgradeneeded: ((ev: unknown) => void) | null
  onsuccess: ((ev: unknown) => void) | null
  onerror: ((ev: unknown) => void) | null
}

export interface IndexedDBFactoryLike {
  open(name: string, version?: number): IndexedDBOpenRequestLike
}

export class HistoryStorageError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'HistoryStorageError'
  }
}

export function createAnalysisId(): string {
  const randomPart =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10)
  return `anl_${Date.now().toString(36)}_${randomPart}`
}

export function computeSeverityCounts(
  findings: readonly AnalysisFinding[],
): SeverityCounts {
  const counts: SeverityCounts = {
    critical: 0,
    high: 0,
    medium: 0,
    low: 0,
    info: 0,
  }
  for (const finding of findings) {
    counts[finding.severity] += 1
  }
  return counts
}

export function createHistoryRecordFromReport(
  id: string,
  report: AnalysisReport,
  source: HistoryAnalysisSource,
  timestamp: string = new Date().toISOString(),
): AnalysisHistoryRecord {
  return {
    id,
    timestamp,
    language: report.language,
    status: report.status,
    statusMessage: report.statusMessage,
    analyzedLines: report.analyzedLines,
    source,
    severityCounts: computeSeverityCounts(report.findings),
    categoryCounts: { ...report.counts },
    findings: report.findings.map((finding) => ({ ...finding })),
  }
}

const VALID_LANGUAGES = new Set(['python', 'javascript', 'java', 'cpp'])
const VALID_SOURCES = new Set(['static', 'ai', 'hybrid'])
const VALID_STATUSES = new Set(['completed', 'unsupported', 'error'])

export function isValidHistoryRecord(
  value: unknown,
): value is AnalysisHistoryRecord {
  if (!value || typeof value !== 'object') {
    return false
  }
  const rec = value as Partial<AnalysisHistoryRecord>
  if (
    typeof rec.id !== 'string' ||
    rec.id.trim().length === 0 ||
    typeof rec.timestamp !== 'string' ||
    Number.isNaN(Date.parse(rec.timestamp)) ||
    typeof rec.language !== 'string' ||
    !VALID_LANGUAGES.has(rec.language) ||
    typeof rec.status !== 'string' ||
    !VALID_STATUSES.has(rec.status) ||
    typeof rec.source !== 'string' ||
    !VALID_SOURCES.has(rec.source) ||
    typeof rec.statusMessage !== 'string' ||
    typeof rec.analyzedLines !== 'number' ||
    !rec.severityCounts ||
    typeof rec.severityCounts !== 'object' ||
    !rec.categoryCounts ||
    typeof rec.categoryCounts !== 'object' ||
    !Array.isArray(rec.findings)
  ) {
    return false
  }

  const sc = rec.severityCounts as Partial<SeverityCounts>
  if (
    typeof sc.critical !== 'number' ||
    typeof sc.high !== 'number' ||
    typeof sc.medium !== 'number' ||
    typeof sc.low !== 'number' ||
    typeof sc.info !== 'number'
  ) {
    return false
  }

  return true
}

function resolveIndexedDb(
  idbFactory?: IndexedDBFactoryLike,
): IndexedDBFactoryLike {
  const globalFactory = (
    globalThis as { indexedDB?: IndexedDBFactoryLike }
  ).indexedDB
  const factory = idbFactory ?? globalFactory
  if (!factory) {
    throw new HistoryStorageError(
      'IndexedDB is not available in this browser environment.',
    )
  }
  return factory
}

export function initHistoryDb(
  idbFactory?: IndexedDBFactoryLike,
): Promise<IndexedDBDatabaseLike> {
  let factory: IndexedDBFactoryLike
  try {
    factory = resolveIndexedDb(idbFactory)
  } catch (error) {
    return Promise.reject(error)
  }

  return new Promise((resolve, reject) => {
    let request: IndexedDBOpenRequestLike
    try {
      request = factory.open(HISTORY_DB_NAME, HISTORY_DB_VERSION)
    } catch {
      reject(new HistoryStorageError('Failed to open local history database.'))
      return
    }

    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(HISTORY_STORE_NAME)) {
        const store = db.createObjectStore(HISTORY_STORE_NAME, {
          keyPath: 'id',
        })
        store.createIndex('by_timestamp', 'timestamp', { unique: false })
      }
    }

    request.onsuccess = () => {
      resolve(request.result)
    }

    request.onerror = () => {
      reject(
        new HistoryStorageError('Unable to initialize local analysis history.'),
      )
    }
  })
}

async function withStore<T>(
  mode: 'readonly' | 'readwrite',
  idbFactory: IndexedDBFactoryLike | undefined,
  run: (store: IndexedDBObjectStoreLike) => IndexedDBRequestLike<T>,
): Promise<T> {
  const db = await initHistoryDb(idbFactory)
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(HISTORY_STORE_NAME, mode)
      const store = tx.objectStore(HISTORY_STORE_NAME)
      const req = run(store)

      req.onsuccess = () => resolve(req.result)
      req.onerror = () =>
        reject(new HistoryStorageError('Local history storage operation failed.'))
      tx.onerror = () =>
        reject(new HistoryStorageError('Local history transaction failed.'))
    })
  } finally {
    db.close()
  }
}

export async function saveHistoryRecord(
  record: AnalysisHistoryRecord,
  idbFactory?: IndexedDBFactoryLike,
): Promise<void> {
  await withStore('readwrite', idbFactory, (store) => store.put(record))
  notifyHistoryChanged()
}

export async function updateHistoryRecordWithReport(
  id: string,
  report: AnalysisReport,
  source: HistoryAnalysisSource,
  idbFactory?: IndexedDBFactoryLike,
): Promise<AnalysisHistoryRecord> {
  const existing = await withStore<unknown>('readonly', idbFactory, (store) =>
    store.get(id),
  )

  const timestamp = isValidHistoryRecord(existing)
    ? existing.timestamp
    : new Date().toISOString()

  const updated = createHistoryRecordFromReport(id, report, source, timestamp)
  await saveHistoryRecord(updated, idbFactory)
  return updated
}

export async function listHistoryRecords(
  idbFactory?: IndexedDBFactoryLike,
): Promise<AnalysisHistoryRecord[]> {
  const rawRecords = await withStore<unknown[]>(
    'readonly',
    idbFactory,
    (store) => store.getAll(),
  )

  if (!Array.isArray(rawRecords)) {
    return []
  }

  return rawRecords
    .filter(isValidHistoryRecord)
    .sort((a, b) => b.timestamp.localeCompare(a.timestamp))
}

export async function deleteHistoryRecord(
  id: string,
  idbFactory?: IndexedDBFactoryLike,
): Promise<void> {
  await withStore('readwrite', idbFactory, (store) => store.delete(id))
  notifyHistoryChanged()
}

export async function clearHistoryRecords(
  idbFactory?: IndexedDBFactoryLike,
): Promise<void> {
  await withStore('readwrite', idbFactory, (store) => store.clear())
  notifyHistoryChanged()
}

export const HISTORY_UPDATED_EVENT = 'bugfix:history-updated'

function notifyHistoryChanged(): void {
  const target = globalThis as {
    dispatchEvent?: (event: unknown) => boolean
    CustomEvent?: new (type: string) => unknown
  }
  if (
    typeof target.dispatchEvent === 'function' &&
    typeof target.CustomEvent === 'function'
  ) {
    target.dispatchEvent(new target.CustomEvent(HISTORY_UPDATED_EVENT))
  }
}

export interface DashboardMetrics {
  totalAnalyses: number
  totalFindings: number
  highSeverityFindings: number
  lastScanAt: string | null
  lastLanguage: SupportedLanguageId | null
}

export function computeDashboardMetrics(
  records: readonly AnalysisHistoryRecord[],
): DashboardMetrics {
  if (records.length === 0) {
    return {
      totalAnalyses: 0,
      totalFindings: 0,
      highSeverityFindings: 0,
      lastScanAt: null,
      lastLanguage: null,
    }
  }

  let totalFindings = 0
  let highSeverityFindings = 0
  let newestRecord = records[0]

  for (const record of records) {
    totalFindings += record.findings.length
    highSeverityFindings +=
      record.severityCounts.critical + record.severityCounts.high
    if (record.timestamp.localeCompare(newestRecord.timestamp) > 0) {
      newestRecord = record
    }
  }

  return {
    totalAnalyses: records.length,
    totalFindings,
    highSeverityFindings,
    lastScanAt: newestRecord.timestamp,
    lastLanguage: newestRecord.language,
  }
}

export interface HistoryFilterOptions {
  query: string
  language: 'all' | SupportedLanguageId
  severity: 'all' | FindingSeverity
}

export function filterHistoryRecords(
  records: readonly AnalysisHistoryRecord[],
  filters: HistoryFilterOptions,
): AnalysisHistoryRecord[] {
  const normalizedQuery = filters.query.trim().toLowerCase()

  return records.filter((record) => {
    if (filters.language !== 'all' && record.language !== filters.language) {
      return false
    }

    if (
      filters.severity !== 'all' &&
      record.severityCounts[filters.severity] === 0
    ) {
      return false
    }

    if (normalizedQuery.length > 0) {
      const matchesId = record.id.toLowerCase().includes(normalizedQuery)
      const matchesLanguage = record.language
        .toLowerCase()
        .includes(normalizedQuery)
      if (!matchesId && !matchesLanguage) {
        return false
      }
    }

    return true
  })
}
