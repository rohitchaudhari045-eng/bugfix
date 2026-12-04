import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { analyzeCodeLocally } from '../src/engine/staticAnalyzer.ts'
import {
  describeBackendHealth,
  getCachedBackendHealth,
  resetBackendHealthCache,
} from '../src/services/analyzeClient.ts'
import {
  computeDashboardMetrics,
  createHistoryRecordFromReport,
  HistoryStorageError,
  listHistoryRecords,
  type IndexedDBFactoryLike,
} from '../src/services/historyStore.ts'

describe('Dashboard metric aggregation', () => {
  it('handles empty history gracefully', () => {
    const metrics = computeDashboardMetrics([])
    assert.deepEqual(metrics, {
      totalAnalyses: 0,
      totalFindings: 0,
      highSeverityFindings: 0,
      lastScanAt: null,
      lastLanguage: null,
    })
  })

  it('aggregates total analyses, total findings, critical+high counts, and newest scan', () => {
    const pyReport = analyzeCodeLocally(
      'python',
      'def bad(items=[]):\n    return eval("1")',
    )
    const jsReport = analyzeCodeLocally('javascript', 'var x = 1;\nconsole.log(x);')

    const olderPy = createHistoryRecordFromReport(
      'anl_1',
      pyReport,
      'static',
      '2026-12-04T10:00:00.000Z',
    )
    const newerJs = createHistoryRecordFromReport(
      'anl_2',
      jsReport,
      'static',
      '2026-12-04T12:00:00.000Z',
    )

    // Pass unsorted order to confirm newest timestamp is still picked
    const metrics = computeDashboardMetrics([olderPy, newerJs])

    assert.equal(metrics.totalAnalyses, 2)
    assert.equal(
      metrics.totalFindings,
      pyReport.findings.length + jsReport.findings.length,
    )
    // Python snippet has 1 critical (eval) + 1 high (mutable default); JS has 0 critical/high
    assert.equal(metrics.highSeverityFindings, 2)
    assert.equal(metrics.lastScanAt, '2026-12-04T12:00:00.000Z')
    assert.equal(metrics.lastLanguage, 'javascript')
  })

  it('propagates HistoryStorageError when storage fails', async () => {
    const failingFactory: IndexedDBFactoryLike = {
      open() {
        throw new Error('IndexedDB blocked')
      },
    }

    await assert.rejects(
      () => listHistoryRecords(failingFactory),
      HistoryStorageError,
    )
  })
})

describe('Settings Analysis Engine Status & health caching', () => {
  it('describes loading, offline, unconfigured, and configured states distinctly', () => {
    const loading = describeBackendHealth(null, true)
    assert.equal(loading.apiBadgeLabel, 'Checking…')
    assert.equal(loading.aiBadgeLabel, 'Checking…')

    const offline = describeBackendHealth(
      { reachable: false, aiConfigured: false, provider: 'none' },
      false,
    )
    assert.equal(offline.apiBadgeLabel, 'Offline / Local Only')
    assert.equal(offline.aiBadgeLabel, 'Unavailable')

    const unconfigured = describeBackendHealth(
      { reachable: true, aiConfigured: false, provider: 'none' },
      false,
    )
    assert.equal(unconfigured.apiBadgeLabel, 'Reachable')
    assert.equal(unconfigured.aiBadgeLabel, 'Not Configured')

    const configured = describeBackendHealth(
      { reachable: true, aiConfigured: true, provider: 'gemini' },
      false,
    )
    assert.equal(configured.apiBadgeLabel, 'Reachable')
    assert.equal(configured.aiBadgeLabel, 'Configured')
    assert.ok(configured.aiDetail.includes('gemini'))
  })

  it('caches GET /api/health responses and supports forceRefresh', async () => {
    resetBackendHealthCache()
    let callCount = 0

    const mockFetch = async () => {
      callCount += 1
      return new Response(
        JSON.stringify({
          status: 'ok',
          ai: { provider: 'none', configured: false },
        }),
        { status: 200 },
      )
    }

    const first = await getCachedBackendHealth({
      fetchImpl: mockFetch as typeof fetch,
    })
    const second = await getCachedBackendHealth({
      fetchImpl: mockFetch as typeof fetch,
    })
    assert.equal(callCount, 1)
    assert.equal(first.reachable, true)
    assert.equal(second.aiConfigured, false)

    await getCachedBackendHealth({
      forceRefresh: true,
      fetchImpl: mockFetch as typeof fetch,
    })
    assert.equal(callCount, 2)
  })

  it('handles network failures cleanly in getCachedBackendHealth', async () => {
    resetBackendHealthCache()
    const failingFetch = async () => {
      throw new Error('Network down')
    }

    const status = await getCachedBackendHealth({
      fetchImpl: failingFetch as typeof fetch,
      timeoutMs: 50,
    })

    assert.deepEqual(status, {
      reachable: false,
      aiConfigured: false,
      provider: 'none',
    })
  })
})
