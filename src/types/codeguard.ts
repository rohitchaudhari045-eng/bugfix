export type NavSection = 'dashboard' | 'analyzer' | 'history' | 'settings'

export type SupportedLanguageId = 'python' | 'javascript' | 'java' | 'cpp'

export type ResultCategoryId = 'bugs' | 'security' | 'quality' | 'suggestions'

export type FindingSeverity = 'critical' | 'high' | 'medium' | 'low' | 'info'

export type FindingConfidence = 'high' | 'medium' | 'low'

export interface LanguageOption {
  id: SupportedLanguageId
  label: string
  monacoLanguage: string
  fileExtension: string
  starterCode: string
  supportsLocalAnalysis: boolean
}

export interface ResultCategoryMeta {
  id: ResultCategoryId
  title: string
  description: string
  emptyStateTitle: string
  emptyStateDetail: string
}

export interface AnalyzerPreferences {
  fontSize: number
  tabSize: number
  minimap: boolean
  wordWrap: boolean
  lineNumbers: boolean
}

export type AnalysisSource = 'static' | 'ai'

export type HistoryAnalysisSource = 'static' | 'ai' | 'hybrid'

export type SeverityCounts = Record<FindingSeverity, number>

export interface AnalysisHistoryRecord {
  id: string
  timestamp: string
  language: SupportedLanguageId
  status: 'completed' | 'unsupported' | 'error'
  statusMessage: string
  analyzedLines: number
  source: HistoryAnalysisSource
  severityCounts: SeverityCounts
  categoryCounts: Record<ResultCategoryId, number>
  findings: AnalysisFinding[]
}

export interface AnalysisFinding {
  id: string
  ruleId: string
  category: ResultCategoryId
  severity: FindingSeverity
  confidence?: FindingConfidence
  title: string
  line: number
  column?: number
  snippet: string
  explanation: string
  suggestion: string
  source?: AnalysisSource
}

export interface AnalysisReport {
  language: SupportedLanguageId
  status: 'completed' | 'unsupported' | 'error'
  statusMessage: string
  analyzedLines: number
  analyzedAt: string
  findings: AnalysisFinding[]
  counts: Record<ResultCategoryId, number>
}
