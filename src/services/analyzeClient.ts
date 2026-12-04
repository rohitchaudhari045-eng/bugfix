import type {
  AnalysisFinding,
  AnalysisReport,
  SupportedLanguageId,
} from '../types/codeguard.ts'

export interface BackendHealthStatus {
  reachable: boolean
  aiConfigured: boolean
  provider: string
}

export type RemoteAnalysisFailureReason =
  | 'not_implemented'
  | 'unconfigured'
  | 'rate_limited'
  | 'timeout'
  | 'unavailable'
  | 'invalid_response'

export type RemoteAnalysisOutcome =
  | { ok: true; report: AnalysisReport }
  | {
      ok: false
      reason: RemoteAnalysisFailureReason
      statusCode?: number
      message: string
    }

interface ApiFindingPayload {
  id: string
  ruleId: string
  category: AnalysisFinding['category']
  severity: AnalysisFinding['severity']
  title: string
  line: number
  column: number | null
  snippet: string
  explanation: string
  suggestedFix: string
  source: 'static' | 'ai'
}

interface ApiAnalyzePayload {
  language: SupportedLanguageId
  status: 'completed' | 'unsupported'
  statusMessage: string
  analyzedLines: number
  analyzedAt: string
  counts: AnalysisReport['counts']
  findings: ApiFindingPayload[]
}

const DEFAULT_HEALTH_TIMEOUT_MS = 2_000
const DEFAULT_ANALYZE_TIMEOUT_MS = 15_000
const HEALTH_CACHE_TTL_MS = 30_000

let cachedHealth: { status: BackendHealthStatus; fetchedAt: number } | null =
  null
let inFlightHealth: Promise<BackendHealthStatus> | null = null

export interface EngineStatusPresentation {
  apiBadgeLabel: string
  apiBadgeTone: 'accent' | 'success' | 'warning'
  apiDetail: string
  aiBadgeLabel: string
  aiBadgeTone: 'accent' | 'success' | 'warning'
  aiDetail: string
}

export function describeBackendHealth(
  health: BackendHealthStatus | null,
  isLoading: boolean,
): EngineStatusPresentation {
  if (isLoading || health === null) {
    return {
      apiBadgeLabel: 'Checking…',
      apiBadgeTone: 'accent',
      apiDetail: 'Checking GET /api/health availability',
      aiBadgeLabel: 'Checking…',
      aiBadgeTone: 'accent',
      aiDetail: 'Waiting for backend health response',
    }
  }

  if (!health.reachable) {
    return {
      apiBadgeLabel: 'Offline / Local Only',
      apiBadgeTone: 'warning',
      apiDetail:
        'Backend /api/health is unreachable; local static analysis remains active.',
      aiBadgeLabel: 'Unavailable',
      aiBadgeTone: 'warning',
      aiDetail: 'AI analysis requires a reachable backend API.',
    }
  }

  if (!health.aiConfigured) {
    return {
      apiBadgeLabel: 'Reachable',
      apiBadgeTone: 'success',
      apiDetail: 'GET /api/health responded 200 OK',
      aiBadgeLabel: 'Not Configured',
      aiBadgeTone: 'warning',
      aiDetail: `Provider (${health.provider}) is not enabled on the server.`,
    }
  }

  return {
    apiBadgeLabel: 'Reachable',
    apiBadgeTone: 'success',
    apiDetail: 'GET /api/health responded 200 OK',
    aiBadgeLabel: 'Configured',
    aiBadgeTone: 'accent',
    aiDetail: `Active server provider: ${health.provider}`,
  }
}

export function resetBackendHealthCache(): void {
  cachedHealth = null
  inFlightHealth = null
}

export async function getCachedBackendHealth(options?: {
  forceRefresh?: boolean
  fetchImpl?: typeof fetch
  timeoutMs?: number
}): Promise<BackendHealthStatus> {
  const forceRefresh = options?.forceRefresh ?? false
  const now = Date.now()

  if (
    !forceRefresh &&
    cachedHealth &&
    now - cachedHealth.fetchedAt < HEALTH_CACHE_TTL_MS
  ) {
    return cachedHealth.status
  }

  if (!forceRefresh && inFlightHealth) {
    return inFlightHealth
  }

  const promise = checkBackendHealth(
    options?.fetchImpl,
    options?.timeoutMs,
  ).then((status) => {
    cachedHealth = { status, fetchedAt: Date.now() }
    inFlightHealth = null
    return status
  })

  inFlightHealth = promise
  return promise
}

export async function checkBackendHealth(
  fetchImpl: typeof fetch = fetch,
  timeoutMs: number = DEFAULT_HEALTH_TIMEOUT_MS,
): Promise<BackendHealthStatus> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)

  try {
    const response = await fetchImpl('/api/health', {
      method: 'GET',
      signal: controller.signal,
    })

    if (!response.ok) {
      return { reachable: false, aiConfigured: false, provider: 'none' }
    }

    const data = (await response.json()) as {
      ai?: { configured?: boolean; provider?: string }
    }

    return {
      reachable: true,
      aiConfigured: Boolean(data?.ai?.configured),
      provider: data?.ai?.provider ?? 'none',
    }
  } catch {
    return { reachable: false, aiConfigured: false, provider: 'none' }
  } finally {
    clearTimeout(timer)
  }
}

function mapFailureStatus(statusCode: number): RemoteAnalysisOutcome {
  if (statusCode === 501) {
    return {
      ok: false,
      reason: 'not_implemented',
      statusCode,
      message: 'Remote AI analysis is not implemented yet; using local static results.',
    }
  }
  if (statusCode === 503) {
    return {
      ok: false,
      reason: 'unconfigured',
      statusCode,
      message: 'No AI analysis provider is configured on the server; using local static results.',
    }
  }
  if (statusCode === 429) {
    return {
      ok: false,
      reason: 'rate_limited',
      statusCode,
      message: 'Remote analysis rate limit reached; using local static results.',
    }
  }
  if (statusCode === 504) {
    return {
      ok: false,
      reason: 'timeout',
      statusCode,
      message: 'Remote analysis timed out; using local static results.',
    }
  }
  return {
    ok: false,
    reason: 'unavailable',
    statusCode,
    message: 'Remote analysis service is unavailable; using local static results.',
  }
}

export async function requestRemoteAnalysis(
  input: { language: SupportedLanguageId; code: string; filename?: string },
  options?: {
    fetchImpl?: typeof fetch
    timeoutMs?: number
  },
): Promise<RemoteAnalysisOutcome> {
  const fetchImpl = options?.fetchImpl ?? fetch
  const timeoutMs = options?.timeoutMs ?? DEFAULT_ANALYZE_TIMEOUT_MS
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)

  try {
    const response = await fetchImpl('/api/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
      signal: controller.signal,
    })

    if (!response.ok) {
      return mapFailureStatus(response.status)
    }

    const payload = (await response.json()) as Partial<ApiAnalyzePayload>
    if (
      !payload ||
      !payload.language ||
      !payload.status ||
      !Array.isArray(payload.findings) ||
      !payload.counts
    ) {
      return {
        ok: false,
        reason: 'invalid_response',
        statusCode: response.status,
        message: 'Received an unexpected response from the analysis endpoint.',
      }
    }

    const findings: AnalysisFinding[] = payload.findings.map((item) => ({
      id: item.id,
      ruleId: item.ruleId,
      category: item.category,
      severity: item.severity,
      title: item.title,
      line: item.line,
      column: item.column ?? undefined,
      snippet: item.snippet,
      explanation: item.explanation,
      suggestion: item.suggestedFix,
      source: item.source,
    }))

    return {
      ok: true,
      report: {
        language: payload.language,
        status: payload.status,
        statusMessage: payload.statusMessage ?? 'Analysis completed.',
        analyzedLines: payload.analyzedLines ?? 0,
        analyzedAt: payload.analyzedAt ?? new Date().toISOString(),
        findings,
        counts: payload.counts,
      },
    }
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      return {
        ok: false,
        reason: 'timeout',
        message: 'Remote analysis request timed out; using local static results.',
      }
    }
    return {
      ok: false,
      reason: 'unavailable',
      message: 'Remote analysis endpoint is unreachable; using local static results.',
    }
  } finally {
    clearTimeout(timer)
  }
}
