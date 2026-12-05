export interface GeminiServerConfig {
  isConfigured: boolean
  model: string
}

const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite'

/**
 * Inspects server-side Gemini configuration without exposing the API key.
 * Never import this module from frontend `src/` files.
 */
export function getGeminiServerConfig(): GeminiServerConfig {
  const rawKey = process.env.GEMINI_API_KEY
  const isConfigured = typeof rawKey === 'string' && rawKey.trim().length > 0
  const model = process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL

  return {
    isConfigured,
    model,
  }
}

/**
 * Returns the trimmed GEMINI_API_KEY for server-side SDK/fetch calls.
 * Throws if missing so callers fail explicitly when Gemini integration is enabled.
 */
export function requireGeminiApiKey(): string {
  const rawKey = process.env.GEMINI_API_KEY?.trim()
  if (!rawKey) {
    throw new Error('GEMINI_API_KEY is not configured on the server.')
  }
  return rawKey
}
