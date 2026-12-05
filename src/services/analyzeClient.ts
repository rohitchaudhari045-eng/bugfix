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
  confidence?: AnalysisFinding['confidence']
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
  statusMessage?: string
  analyzedLines?: number
  analyzedAt?: string
  counts: AnalysisReport['counts']
  findings: ApiFindingPayload[]
}

const VALID_LANGUAGES = new Set<string>(['python', 'javascript', 'java', 'cpp'])
const VALID_CATEGORIES = new Set<string>(['bugs', 'security', 'quality', 'suggestions'])
const VALID_SEVERITIES = new Set<string>(['critical', 'high', 'medium', 'low', 'info'])
const VALID_CONFIDENCES = new Set<string>(['high', 'medium', 'low'])
const VALID_SOURCES = new Set<string>(['static', 'ai'])

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function isNonNegativeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0
}

function isPositiveInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1
}

function isValidCounts(value: unknown): value is AnalysisReport['counts'] {
  if (!isRecord(value)) {
    return false
  }
  return (
    isNonNegativeInt(value.bugs) &&
    isNonNegativeInt(value.security) &&
    isNonNegativeInt(value.quality) &&
    isNonNegativeInt(value.suggestions)
  )
}

function isValidApiFinding(value: unknown): value is ApiFindingPayload {
  if (!isRecord(value)) {
    return false
  }
  if (
    !isNonEmptyString(value.id) ||
    !isNonEmptyString(value.ruleId) ||
    !isNonEmptyString(value.title) ||
    !isNonEmptyString(value.snippet) ||
    !isNonEmptyString(value.explanation) ||
    !isNonEmptyString(value.suggestedFix)
  ) {
    return false
  }
  if (typeof value.category !== 'string' || !VALID_CATEGORIES.has(value.category)) {
    return false
  }
  if (typeof value.severity !== 'string' || !VALID_SEVERITIES.has(value.severity)) {
    return false
  }
  if (
    value.confidence !== undefined &&
    (typeof value.confidence !== 'string' || !VALID_CONFIDENCES.has(value.confidence))
  ) {
    return false
  }
  if (!isPositiveInt(value.line)) {
    return false
  }
  if (value.column !== null && !isPositiveInt(value.column)) {
    return false
  }
  if (typeof value.source !== 'string' || !VALID_SOURCES.has(value.source)) {
    return false
  }
  return true
}

function isValidApiAnalyzePayload(value: unknown): value is ApiAnalyzePayload {
  if (!isRecord(value)) {
    return false
  }
  if (typeof value.language !== 'string' || !VALID_LANGUAGES.has(value.language)) {
    return false
  }
  if (value.status !== 'completed' && value.status !== 'unsupported') {
    return false
  }
  if (value.statusMessage !== undefined && !isNonEmptyString(value.statusMessage)) {
    return false
  }
  if (value.analyzedAt !== undefined && !isNonEmptyString(value.analyzedAt)) {
    return false
  }
  if (value.analyzedLines !== undefined && !isNonNegativeInt(value.analyzedLines)) {
    return false
  }
  if (!isValidCounts(value.counts)) {
    return false
  }
  if (!Array.isArray(value.findings) || !value.findings.every(isValidApiFinding)) {
    return false
  }
  return true
}

const DEFAULT_HEALTH_TIMEOUT_MS = 5_000
const DEFAULT_ANALYZE_TIMEOUT_MS = 21_000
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

export interface GlobalEngineBadge {
  label: string
  note: string
  tone: 'accent' | 'success' | 'warning'
  isAiActive: boolean
}

export function getGlobalEngineStatus(
  health: BackendHealthStatus | null,
  isLoading: boolean = false,
): GlobalEngineBadge {
  if (isLoading || health === null) {
    return {
      label: 'Checking Engine…',
      note: 'Checking backend AI availability…',
      tone: 'accent',
      isAiActive: false,
    }
  }

  if (health.reachable && health.aiConfigured) {
    return {
      label: 'Hybrid AI + Static',
      note: 'Gemini AI + local static rules active.',
      tone: 'accent',
      isAiActive: true,
    }
  }

  if (!health.reachable) {
    return {
      label: 'Local Static Engine',
      note: 'Backend unreachable; local static rules active.',
      tone: 'warning',
      isAiActive: false,
    }
  }

  return {
    label: 'Local Static Engine',
    note: 'Rule-based checks active for Python & JavaScript.',
    tone: 'success',
    isAiActive: false,
  }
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
  )
    .then((status) => {
      cachedHealth = status.reachable
        ? { status, fetchedAt: Date.now() }
        : null
      return status
    })
    .finally(() => {
      inFlightHealth = null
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
  if (statusCode === 502) {
    return {
      ok: false,
      reason: 'invalid_response',
      statusCode,
      message: 'AI provider returned an invalid or failed response; using local static results.',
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

    let rawPayload: unknown
    try {
      rawPayload = await response.json()
    } catch (jsonError) {
      if (jsonError instanceof Error && jsonError.name === 'AbortError') {
        throw jsonError
      }
      return {
        ok: false,
        reason: 'invalid_response',
        statusCode: response.status,
        message: 'Received malformed JSON from the analysis endpoint.',
      }
    }

    if (!isValidApiAnalyzePayload(rawPayload)) {
      return {
        ok: false,
        reason: 'invalid_response',
        statusCode: response.status,
        message: 'Received an unexpected response from the analysis endpoint.',
      }
    }

    const findings: AnalysisFinding[] = rawPayload.findings.map((item) => ({
      id: item.id,
      ruleId: item.ruleId,
      category: item.category,
      severity: item.severity,
      confidence:
        item.confidence ?? (item.source === 'ai' ? 'medium' : undefined),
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
        language: rawPayload.language,
        status: rawPayload.status,
        statusMessage: rawPayload.statusMessage ?? 'Analysis completed.',
        analyzedLines: rawPayload.analyzedLines ?? 0,
        analyzedAt: rawPayload.analyzedAt ?? new Date().toISOString(),
        findings,
        counts: rawPayload.counts,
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
