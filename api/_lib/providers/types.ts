import type { NormalizedFinding } from '../schema.ts'
import type { SupportedLanguage } from '../validation.ts'

export interface NormalizedAnalyzeInput {
  requestId: string
  language: SupportedLanguage
  code: string
  filename?: string
  lineCount: number
}

export interface AIProviderStatus {
  provider: string
  configured: boolean
  model: string | null
}

/**
 * Provider-independent AI analysis adapter contract.
 * Implementations must treat submitted code strictly as untrusted text
 * and never execute it.
 */
export interface AIAnalysisProvider {
  readonly name: string
  isConfigured(): boolean
  getModel(): string | null
  analyze(
    input: NormalizedAnalyzeInput,
    signal: AbortSignal,
  ): Promise<NormalizedFinding[]>
}
