import { z } from 'zod'

export const SUPPORTED_LANGUAGES = [
  'python',
  'javascript',
  'java',
  'cpp',
] as const

export const MAX_CODE_LENGTH = 50_000

export const analyzeRequestSchema = z.object({
  language: z.enum(SUPPORTED_LANGUAGES, {
    error: 'Language must be one of: python, javascript, java, cpp.',
  }),
  code: z
    .string({
      error: 'Code must be a string.',
    })
    .trim()
    .min(1, 'Code snippet cannot be empty.')
    .max(
      MAX_CODE_LENGTH,
      `Code snippet must not exceed ${MAX_CODE_LENGTH} characters.`,
    ),
  filename: z
    .string()
    .trim()
    .min(1, 'Filename cannot be empty when provided.')
    .max(255, 'Filename must not exceed 255 characters.')
    .optional(),
})

export type SupportedLanguage = (typeof SUPPORTED_LANGUAGES)[number]
export type AnalyzeRequest = z.infer<typeof analyzeRequestSchema>

export interface ValidationIssue {
  field: string
  message: string
}

export type ParseAnalyzeResult =
  | { success: true; data: AnalyzeRequest; issues?: never }
  | { success: false; issues: ValidationIssue[]; data?: never }

export function parseAnalyzeRequest(payload: unknown): ParseAnalyzeResult {
  const result = analyzeRequestSchema.safeParse(payload)
  if (result.success) {
    return { success: true, data: result.data }
  }

  const issues: ValidationIssue[] = result.error.issues.map((issue) => ({
    field: issue.path.length > 0 ? issue.path.join('.') : 'body',
    message: issue.message,
  }))

  return { success: false, issues }
}
