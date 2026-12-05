import { useEffect, useRef, useState } from 'react'
import Editor, { type OnMount } from '@monaco-editor/react'
import {
  ChevronDown,
  FileCode2,
  RotateCcw,
  Sparkles,
  Trash2,
} from 'lucide-react'
import { SUPPORTED_LANGUAGES } from '../constants/languages'
import { mergeHybridReport } from '../engine/hybridMerger'
import { analyzeCodeLocally } from '../engine/staticAnalyzer'
import {
  getCachedBackendHealth,
  requestRemoteAnalysis,
  type BackendHealthStatus,
} from '../services/analyzeClient'
import {
  createAnalysisId,
  createHistoryRecordFromReport,
  saveHistoryRecord,
  updateHistoryRecordWithReport,
} from '../services/historyStore'
import type {
  AnalysisReport,
  AnalyzerPreferences,
  SupportedLanguageId,
} from '../types/codeguard'
import { ResultsPanel } from './ResultsPanel'

interface CodeAnalyzerViewProps {
  selectedLanguage: SupportedLanguageId
  onChangeLanguage: (language: SupportedLanguageId) => void
  codeByLanguage: Record<SupportedLanguageId, string>
  onChangeCode: (language: SupportedLanguageId, nextCode: string) => void
  preferences: AnalyzerPreferences
  backendHealth?: BackendHealthStatus | null
  onUpdateBackendHealth?: (status: BackendHealthStatus) => void
}

export function CodeAnalyzerView({
  selectedLanguage,
  onChangeLanguage,
  codeByLanguage,
  onChangeCode,
  preferences,
  backendHealth: propBackendHealth,
  onUpdateBackendHealth,
}: CodeAnalyzerViewProps) {
  const [report, setReport] = useState<AnalysisReport | null>(null)
  const [isStale, setIsStale] = useState(false)
  const [isAiPending, setIsAiPending] = useState(false)
  const [aiNotice, setAiNotice] = useState<string | null>(null)
  const [localBackendHealth, setLocalBackendHealth] =
    useState<BackendHealthStatus | null>(null)
  const backendHealth =
    propBackendHealth !== undefined ? propBackendHealth : localBackendHealth
  const setBackendHealth = (status: BackendHealthStatus) => {
    setLocalBackendHealth(status)
    onUpdateBackendHealth?.(status)
  }
  const scanSequenceRef = useRef(0)
  const editorRef = useRef<Parameters<OnMount>[0] | null>(null)

  useEffect(() => {
    if (propBackendHealth !== undefined) {
      return
    }
    let active = true
    void getCachedBackendHealth().then((status) => {
      if (active) {
        setLocalBackendHealth(status)
      }
    })
    return () => {
      active = false
    }
  }, [propBackendHealth])

  const currentLanguage =
    SUPPORTED_LANGUAGES.find((lang) => lang.id === selectedLanguage) ??
    SUPPORTED_LANGUAGES[0]

  const currentCode = codeByLanguage[selectedLanguage] ?? ''
  const lineCount = currentCode === '' ? 0 : currentCode.split('\n').length
  const charCount = currentCode.length

  const handleEditorMount: OnMount = (editor) => {
    editorRef.current = editor
  }

  const handleJumpToLine = (line: number, column = 1) => {
    const editor = editorRef.current
    if (!editor) {
      return
    }
    editor.revealLineInCenter(line)
    editor.setPosition({ lineNumber: line, column })
    editor.focus()
  }

  const handleLanguageSelect = (nextId: SupportedLanguageId) => {
    scanSequenceRef.current += 1
    onChangeLanguage(nextId)
    setReport(null)
    setIsStale(false)
    setIsAiPending(false)
    setAiNotice(null)
  }

  const handleCodeChange = (nextCode: string) => {
    scanSequenceRef.current += 1
    onChangeCode(selectedLanguage, nextCode)
    setIsAiPending(false)
    if (report) {
      setIsStale(true)
    }
  }

  const handleResetTemplate = () => {
    scanSequenceRef.current += 1
    onChangeCode(selectedLanguage, currentLanguage.starterCode)
    setReport(null)
    setIsStale(false)
    setIsAiPending(false)
    setAiNotice(null)
  }

  const handleClearEditor = () => {
    scanSequenceRef.current += 1
    onChangeCode(selectedLanguage, '')
    setReport(null)
    setIsStale(false)
    setIsAiPending(false)
    setAiNotice(null)
  }

  const handleAnalyzeClick = async () => {
    const scanId = scanSequenceRef.current + 1
    scanSequenceRef.current = scanId

    const staticReport = analyzeCodeLocally(selectedLanguage, currentCode)
    setReport(staticReport)
    setIsStale(false)
    setAiNotice(null)

    if (staticReport.status === 'unsupported' || staticReport.status === 'error') {
      setIsAiPending(false)
      return
    }

    const analysisId = createAnalysisId()
    const initialRecord = createHistoryRecordFromReport(
      analysisId,
      staticReport,
      'static',
    )
    void saveHistoryRecord(initialRecord).catch(() => {})

    let resolvedHealth = backendHealth
    if (resolvedHealth === null || !resolvedHealth.reachable) {
      setIsAiPending(true)
      resolvedHealth = await getCachedBackendHealth()
      if (scanSequenceRef.current !== scanId) {
        return
      }
      setBackendHealth(resolvedHealth)
    }

    if (!resolvedHealth.reachable) {
      setIsAiPending(false)
      setAiNotice('Backend AI service is unreachable; showing local static results.')
      return
    }

    if (!resolvedHealth.aiConfigured) {
      setIsAiPending(false)
      return
    }

    setIsAiPending(true)
    const outcome = await requestRemoteAnalysis({
      language: selectedLanguage,
      code: currentCode,
      filename: `snippet${currentLanguage.fileExtension}`,
    })
    if (scanSequenceRef.current !== scanId) {
      return
    }
    setIsAiPending(false)
    if (outcome.ok) {
      const merged = mergeHybridReport(staticReport, outcome.report)
      setReport(merged)
      setAiNotice(null)
      void updateHistoryRecordWithReport(analysisId, merged, 'hybrid').catch(
        () => {},
      )
    } else {
      setAiNotice(outcome.message)
    }
  }

  return (
    <div className="analyzer-grid">
      <section className="surface-card editor-panel" aria-label="Code editor">
        <div className="panel-toolbar">
          <div className="toolbar-group">
            <span className="file-chip">
              <FileCode2 size={14} />
              <span>snippet{currentLanguage.fileExtension}</span>
            </span>

            <div className="select-control">
              <select
                aria-label="Select programming language"
                className="language-select"
                value={selectedLanguage}
                onChange={(event) =>
                  handleLanguageSelect(
                    event.target.value as SupportedLanguageId,
                  )
                }
              >
                {SUPPORTED_LANGUAGES.map((lang) => (
                  <option key={lang.id} value={lang.id}>
                    {lang.label}
                  </option>
                ))}
              </select>
              <ChevronDown size={14} className="select-chevron" />
            </div>
          </div>

          <div className="toolbar-group">
            <button
              type="button"
              className="btn btn-ghost"
              onClick={handleResetTemplate}
              title="Restore sample snippet"
            >
              <RotateCcw size={14} />
              <span>Reset</span>
            </button>

            <button
              type="button"
              className="btn btn-ghost"
              onClick={handleClearEditor}
              title="Clear editor"
            >
              <Trash2 size={14} />
              <span>Clear</span>
            </button>

            <button
              type="button"
              className="btn btn-primary"
              onClick={handleAnalyzeClick}
              disabled={currentCode.trim().length === 0}
            >
              <Sparkles size={15} />
              <span>Analyze Code</span>
            </button>
          </div>
        </div>

        <div className="monaco-container">
          <Editor
            height="100%"
            theme="vs-dark"
            language={currentLanguage.monacoLanguage}
            value={currentCode}
            onMount={handleEditorMount}
            onChange={(value) => handleCodeChange(value ?? '')}
            options={{
              fontSize: preferences.fontSize,
              tabSize: preferences.tabSize,
              minimap: { enabled: preferences.minimap },
              wordWrap: preferences.wordWrap ? 'on' : 'off',
              lineNumbers: preferences.lineNumbers ? 'on' : 'off',
              scrollBeyondLastLine: false,
              automaticLayout: true,
              padding: { top: 14, bottom: 14 },
              fontFamily:
                "'JetBrains Mono', 'Fira Code', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
              renderLineHighlight: 'all',
              smoothScrolling: true,
            }}
          />
        </div>

        <div className="editor-statusbar">
          <div className="statusbar-items">
            <span>{currentLanguage.label}</span>
            <span>UTF-8</span>
            <span>Spaces: {preferences.tabSize}</span>
          </div>
          <div className="statusbar-items">
            <span>{lineCount} lines</span>
            <span>{charCount} chars</span>
          </div>
        </div>
      </section>

      <ResultsPanel
        selectedLanguageLabel={currentLanguage.label}
        supportsLocalAnalysis={currentLanguage.supportsLocalAnalysis}
        report={report}
        isStale={isStale}
        isAiPending={isAiPending}
        aiNotice={aiNotice}
        onJumpToLine={handleJumpToLine}
      />
    </div>
  )
}
