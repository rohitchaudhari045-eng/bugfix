import { getGeminiServerConfig } from '../env.ts'
import { GeminiProvider } from './geminiProvider.ts'
import type { AIAnalysisProvider, AIProviderStatus } from './types.ts'

/**
 * Resolves the active AI provider from server environment configuration.
 * Returns null if explicitly disabled ('none') or if no credentials are configured.
 */
export function resolveAIProvider(): AIAnalysisProvider | null {
  const requested = process.env.AI_PROVIDER?.trim().toLowerCase()
  if (requested === 'none') {
    return null
  }

  const gemini = new GeminiProvider()
  if (requested === 'gemini' || gemini.isConfigured()) {
    return gemini.isConfigured() ? gemini : null
  }

  return null
}

export function getAIProviderStatus(): AIProviderStatus {
  const active = resolveAIProvider()
  if (active && active.isConfigured()) {
    return {
      provider: active.name,
      configured: true,
      model: active.getModel(),
    }
  }

  const requested = process.env.AI_PROVIDER?.trim().toLowerCase()
  const geminiConfig = getGeminiServerConfig()

  return {
    provider:
      requested === 'gemini' || geminiConfig.isConfigured ? 'gemini' : 'none',
    configured: false,
    model: null,
  }
}
