import { z } from 'zod'
import { SUPPORTED_LANGUAGES } from './validation.ts'

export const FINDING_CATEGORIES = [
  'bugs',
  'security',
  'quality',
  'suggestions',
] as const

export const FINDING_SEVERITIES = [
  'critical',
  'high',
  'medium',
  'low',
  'info',
] as const

export const FINDING_CONFIDENCES = ['high', 'medium', 'low'] as const

export const ANALYSIS_SOURCES = ['static', 'ai'] as const

export const normalizedFindingSchema = z.object({
  id: z.string().min(1),
  ruleId: z.string().min(1),
  category: z.enum(FINDING_CATEGORIES),
  severity: z.enum(FINDING_SEVERITIES),
  confidence: z.enum(FINDING_CONFIDENCES).optional(),
  title: z.string().min(1).max(140),
  line: z.number().int().min(1),
  column: z.number().int().min(1).nullable(),
  snippet: z.string().max(120),
  explanation: z.string().min(1),
  suggestedFix: z.string().min(1),
  source: z.enum(ANALYSIS_SOURCES),
})

export const normalizedAnalysisResponseSchema = z.object({
  requestId: z.string().min(1),
  language: z.enum(SUPPORTED_LANGUAGES),
  status: z.enum(['completed', 'unsupported']),
  statusMessage: z.string().min(1),
  source: z.enum(ANALYSIS_SOURCES),
  analyzedLines: z.number().int().min(0),
  analyzedAt: z.string().min(1),
  counts: z.object({
    bugs: z.number().int().min(0),
    security: z.number().int().min(0),
    quality: z.number().int().min(0),
    suggestions: z.number().int().min(0),
  }),
  findings: z.array(normalizedFindingSchema),
})

export type NormalizedFinding = z.infer<typeof normalizedFindingSchema>
export type NormalizedAnalysisResponse = z.infer<
  typeof normalizedAnalysisResponseSchema
>
