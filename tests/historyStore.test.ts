import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { analyzeCodeLocally } from '../src/engine/staticAnalyzer.ts'
import {
  clearHistoryRecords,
  createHistoryRecordFromReport,
  deleteHistoryRecord,
  filterHistoryRecords,
  HISTORY_STORE_NAME,
  HistoryStorageError,
  initHistoryDb,
  listHistoryRecords,
  saveHistoryRecord,
  updateHistoryRecordWithReport,
  type IndexedDBDatabaseLike,
  type IndexedDBFactoryLike,
  type IndexedDBOpenRequestLike,
  type IndexedDBRequestLike,
} from '../src/services/historyStore.ts'
import type { AnalysisReport } from '../src/types/codeguard.ts'

function createInMemoryIdbFactory(initialItems: unknown[] = []): {
  factory: IndexedDBFactoryLike
  createdIndexes: string[]
} {
  const stores = new Map<string, Map<string, unknown>>()
  const createdIndexes: string[] = []

  if (initialItems.length > 0) {
    const preseeded = new Map<string, unknown>()
    initialItems.forEach((item, index) => {
      const key =
        item && typeof item === 'object' && 'id' in item && typeof item.id === 'string'
          ? item.id
          : `corrupted_${index}`
      preseeded.set(key, item)
    })
    stores.set(HISTORY_STORE_NAME, preseeded)
  }

  function makeRequest<T>(executor: () => T): IndexedDBRequestLike<T> {
    const req: IndexedDBRequestLike<T> = {
      result: undefined as unknown as T,
      onsuccess: null,
      onerror: null,
    }
    queueMicrotask(() => {
      try {
        req.result = executor()
        req.onsuccess?.({})
      } catch {
        req.onerror?.({})
      }
    })
    return req
  }

  const factory: IndexedDBFactoryLike = {
    open(): IndexedDBOpenRequestLike {
      const openReq: IndexedDBOpenRequestLike = {
        result: undefined as unknown as IndexedDBDatabaseLike,
        onupgradeneeded: null,
        onsuccess: null,
        onerror: null,
      }

      const db: IndexedDBDatabaseLike = {
        objectStoreNames: {
          contains: (storeName: string) => stores.has(storeName),
        },
        createObjectStore(storeName: string) {
          if (!stores.has(storeName)) {
            stores.set(storeName, new Map())
          }
          return {
            createIndex(indexName: string) {
              createdIndexes.push(indexName)
              return {}
            },
            put: () => makeRequest(() => undefined),
            get: () => makeRequest(() => undefined),
            getAll: () => makeRequest(() => []),
            delete: () => makeRequest(() => undefined),
            clear: () => makeRequest(() => undefined),
          }
        },
        transaction(storeName: string) {
          return {
            onerror: null,
            objectStore() {
              const map = stores.get(storeName) ?? new Map<string, unknown>()
              return {
                createIndex: () => ({}),
                put: (value: unknown) =>
                  makeRequest(() => {
                    const item = value as { id: string }
                    map.set(item.id, item)
                    return item.id
                  }),
                get: (key: string) => makeRequest(() => map.get(key)),
                getAll: () => makeRequest(() => Array.from(map.values())),
                delete: (key: string) =>
                  makeRequest(() => {
                    map.delete(key)
                    return undefined
                  }),
                clear: () =>
                  makeRequest(() => {
                    map.clear()
                    return undefined
                  }),
              }
            },
          }
        },
        close() {},
      }

      openReq.result = db
      queueMicrotask(() => {
        if (!stores.has(HISTORY_STORE_NAME)) {
          openReq.onupgradeneeded?.({})
        }
        openReq.onsuccess?.({})
      })

      return openReq
    },
  }

  return { factory, createdIndexes }
}

describe('IndexedDB historyStore', () => {
  it('initializes object store and timestamp index', async () => {
    const { factory, createdIndexes } = createInMemoryIdbFactory()
    const db = await initHistoryDb(factory)
    assert.equal(db.objectStoreNames.contains(HISTORY_STORE_NAME), true)
    assert.ok(createdIndexes.includes('by_timestamp'))
    db.close()
  })

  it('saves, reads newest-first, and does not persist raw source code', async () => {
    const { factory } = createInMemoryIdbFactory()
    const pyReport = analyzeCodeLocally('python', 'def bad(x=[]):\n    eval("1")')
    const jsReport = analyzeCodeLocally('javascript', 'var x = 1;')

    const older = createHistoryRecordFromReport(
      'anl_older',
      pyReport,
      'static',
      '2026-12-04T10:00:00.000Z',
    )
    const newer = createHistoryRecordFromReport(
      'anl_newer',
      jsReport,
      'static',
      '2026-12-04T12:00:00.000Z',
    )

    await saveHistoryRecord(older, factory)
    await saveHistoryRecord(newer, factory)

    const records = await listHistoryRecords(factory)
    assert.equal(records.length, 2)
    assert.equal(records[0].id, 'anl_newer')
    assert.equal(records[1].id, 'anl_older')
    assert.equal('code' in records[0], false)
    assert.equal('rawCode' in records[0], false)
  })

  it('updates an existing record when AI findings arrive without duplicating', async () => {
    const { factory } = createInMemoryIdbFactory()
    const staticReport = analyzeCodeLocally('javascript', 'var x = 1;')
    const initial = createHistoryRecordFromReport(
      'anl_hybrid_1',
      staticReport,
      'static',
      '2026-12-04T12:00:00.000Z',
    )
    await saveHistoryRecord(initial, factory)

    const hybridReport: AnalysisReport = {
      ...staticReport,
      findings: [
        ...staticReport.findings,
        {
          id: 'ai-note-1',
          ruleId: 'ai-naming',
          category: 'suggestions',
          severity: 'info',
          title: 'Use a more descriptive variable name',
          line: 1,
          snippet: 'var x = 1;',
          explanation: 'Single-letter names reduce clarity.',
          suggestion: 'Rename x to a meaningful identifier.',
          source: 'ai',
        },
      ],
      counts: { bugs: 0, security: 0, quality: 1, suggestions: 1 },
    }

    const updated = await updateHistoryRecordWithReport(
      'anl_hybrid_1',
      hybridReport,
      'hybrid',
      factory,
    )

    assert.equal(updated.source, 'hybrid')
    assert.equal(updated.timestamp, '2026-12-04T12:00:00.000Z')
    assert.equal(updated.findings.length, 2)

    const all = await listHistoryRecords(factory)
    assert.equal(all.length, 1)
    assert.equal(all[0].source, 'hybrid')
  })

  it('supports search by ID or language and filtering by language and severity', () => {
    const pyReport = analyzeCodeLocally('python', 'eval("1")')
    const jsReport = analyzeCodeLocally('javascript', 'var x = 1;')

    const pyRecord = createHistoryRecordFromReport(
      'anl_py_1',
      pyReport,
      'static',
      '2026-12-04T12:00:00.000Z',
    )
    const jsRecord = createHistoryRecordFromReport(
      'anl_js_2',
      jsReport,
      'static',
      '2026-12-04T12:05:00.000Z',
    )

    const list = [jsRecord, pyRecord]

    assert.equal(
      filterHistoryRecords(list, {
        query: 'anl_py_1',
        language: 'all',
        severity: 'all',
      }).length,
      1,
    )
    assert.equal(
      filterHistoryRecords(list, {
        query: 'javascript',
        language: 'all',
        severity: 'all',
      }).length,
      1,
    )
    assert.equal(
      filterHistoryRecords(list, {
        query: '',
        language: 'python',
        severity: 'critical',
      }).length,
      1,
    )
    assert.equal(
      filterHistoryRecords(list, {
        query: '',
        language: 'javascript',
        severity: 'critical',
      }).length,
      0,
    )
  })

  it('deletes a single record and clears all records', async () => {
    const { factory } = createInMemoryIdbFactory()
    const r1 = createHistoryRecordFromReport(
      'anl_1',
      analyzeCodeLocally('python', 'print(1)'),
      'static',
    )
    const r2 = createHistoryRecordFromReport(
      'anl_2',
      analyzeCodeLocally('javascript', 'var a = 1;'),
      'static',
    )
    await saveHistoryRecord(r1, factory)
    await saveHistoryRecord(r2, factory)

    await deleteHistoryRecord('anl_1', factory)
    let all = await listHistoryRecords(factory)
    assert.equal(all.length, 1)
    assert.equal(all[0].id, 'anl_2')

    await clearHistoryRecords(factory)
    all = await listHistoryRecords(factory)
    assert.equal(all.length, 0)
  })

  it('safely ignores corrupted records in IndexedDB', async () => {
    const valid = createHistoryRecordFromReport(
      'anl_valid',
      analyzeCodeLocally('python', 'x = 1'),
      'static',
    )
    const { factory } = createInMemoryIdbFactory([
      valid,
      { id: 'broken_1', timestamp: 'not-a-date' },
      null,
      'corrupt-string',
    ])

    const records = await listHistoryRecords(factory)
    assert.equal(records.length, 1)
    assert.equal(records[0].id, 'anl_valid')
  })

  it('throws HistoryStorageError when IndexedDB is unavailable or fails', async () => {
    const originalIdb = (globalThis as { indexedDB?: unknown }).indexedDB
    Object.defineProperty(globalThis, 'indexedDB', {
      value: undefined,
      configurable: true,
    })
    try {
      await assert.rejects(() => initHistoryDb(), HistoryStorageError)
    } finally {
      Object.defineProperty(globalThis, 'indexedDB', {
        value: originalIdb,
        configurable: true,
      })
    }

    const failingFactory: IndexedDBFactoryLike = {
      open() {
        throw new Error('SecurityError: blocked')
      },
    }

    await assert.rejects(
      () => listHistoryRecords(failingFactory),
      HistoryStorageError,
    )
  })
})
