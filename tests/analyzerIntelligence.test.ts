import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { analyzeJavaScriptLines } from '../src/engine/jsRules.ts'
import { analyzePythonLines } from '../src/engine/pythonRules.ts'
import {
  analyzeCodeLocally,
  MAX_LOCAL_ANALYSIS_CHARS,
} from '../src/engine/staticAnalyzer.ts'
import { isValidHistoryRecord } from '../src/services/historyStore.ts'

describe('Phase 15B Python analyzer rules, confidence & columns', () => {
  it('detects all 6 new Python rules with accurate lines, columns, and confidence', () => {
    const code = `import unused_mod
import hashlib
import requests
import yaml

def process(raw: str) -> str:
    data = yaml.load(raw)
    digest = hashlib.md5(raw.encode()).hexdigest()
    resp = requests.get("https://example.com", verify=False)
    handle = open("out.txt", "w")
    return digest + str(data) + str(resp) + str(handle)
    dead_var = 1`

    const findings = analyzePythonLines(code.split('\n'))
    const byRule = new Map(findings.map((f) => [f.ruleId, f]))

    const unused = byRule.get('py-unused-import')
    assert.ok(unused)
    assert.equal(unused.line, 1)
    assert.equal(unused.column, 8)
    assert.equal(unused.confidence, 'medium')

    const unsafeYaml = byRule.get('py-unsafe-yaml')
    assert.ok(unsafeYaml)
    assert.equal(unsafeYaml.line, 7)
    assert.equal(unsafeYaml.severity, 'high')
    assert.equal(unsafeYaml.confidence, 'high')

    const weakHash = byRule.get('py-weak-hash')
    assert.ok(weakHash)
    assert.equal(weakHash.line, 8)
    assert.equal(weakHash.confidence, 'high')

    const tlsVerify = byRule.get('py-tls-verify-false')
    assert.ok(tlsVerify)
    assert.equal(tlsVerify.line, 9)
    assert.equal(tlsVerify.severity, 'high')
    assert.equal(tlsVerify.confidence, 'high')

    const openNoWith = byRule.get('py-open-without-with')
    assert.ok(openNoWith)
    assert.equal(openNoWith.line, 10)
    assert.equal(openNoWith.confidence, 'medium')

    const unreachable = byRule.get('py-unreachable-code')
    assert.ok(unreachable)
    assert.equal(unreachable.line, 12)
    assert.equal(unreachable.confidence, 'medium')
  })

  it('avoids false positives on safe Python alternatives', () => {
    const safeCode = `import hashlib
import requests
import yaml

def process_safe(raw: str) -> str:
    data = yaml.load(raw, Loader=yaml.SafeLoader)
    digest = hashlib.sha256(raw.encode()).hexdigest()
    resp = requests.get("https://example.com", verify=True)
    with open("out.txt", "r") as handle:
        content = handle.read()
    return digest + str(data) + str(resp) + content`

    const findings = analyzePythonLines(safeCode.split('\n'))
    assert.equal(findings.length, 0)
  })
})

describe('Phase 15B JavaScript analyzer rules, comments & deduplication', () => {
  it('detects new JS rules with accurate columns and prevents == NaN duplicate', () => {
    const code = `import { unusedHelper } from './helpers'

function run(el, value) {
  el.outerHTML = value;
  el.insertAdjacentHTML('beforeend', value);
  setTimeout("doWork()", 100);
  const p = new Promise(async (resolve) => resolve(value));
  if (value === value) {
    return value == NaN ? p : null;
  }
  return null;
}`

    const findings = analyzeJavaScriptLines(code.split('\n'))
    const ruleIds = findings.map((f) => f.ruleId)

    assert.ok(ruleIds.includes('js-unused-import'))
    assert.ok(ruleIds.includes('js-dom-xss'))
    assert.ok(ruleIds.includes('js-string-timer-eval'))
    assert.ok(ruleIds.includes('js-promise-async-executor'))
    assert.ok(ruleIds.includes('js-self-comparison'))
    assert.ok(ruleIds.includes('js-nan-comparison'))
    // Duplicate prevention: == NaN must NOT also trigger js-loose-equality
    assert.equal(ruleIds.includes('js-loose-equality'), false)

    const unused = findings.find((f) => f.ruleId === 'js-unused-import')
    assert.equal(unused?.line, 1)
    assert.equal(unused?.confidence, 'medium')

    const nanFinding = findings.find((f) => f.ruleId === 'js-nan-comparison')
    assert.equal(nanFinding?.line, 9)
    assert.ok((nanFinding?.column ?? 0) > 1)
  })

  it('tracks mid-line block comments accurately and avoids false positives on safe JS', () => {
    const code = `const safeValue = 1; /* block start
eval("should not trigger");
var legacy = 2;
block end */ const ok = true;
setTimeout(() => ok, 50);
export { safeValue, ok };`

    const findings = analyzeJavaScriptLines(code.split('\n'))
    assert.equal(findings.length, 0)
  })
})

describe('Input size guard, malformed code & history backward compatibility', () => {
  it('allows MAX_LOCAL_ANALYSIS_CHARS and rejects oversized input safely', () => {
    const atLimit = 'x'.repeat(MAX_LOCAL_ANALYSIS_CHARS)
    const okReport = analyzeCodeLocally('python', atLimit)
    assert.equal(okReport.status, 'completed')

    const overLimit = 'x'.repeat(MAX_LOCAL_ANALYSIS_CHARS + 1)
    const errReport = analyzeCodeLocally('python', overLimit)
    assert.equal(errReport.status, 'error')
    assert.equal(errReport.findings.length, 0)
    assert.ok(errReport.statusMessage.includes('50,000'))
  })

  it('handles malformed syntax without throwing', () => {
    const malformedPy = 'def (broken:::\n    [[[unclosed'
    const malformedJs = 'function ( { === ?? /* unclosed'
    assert.doesNotThrow(() => analyzeCodeLocally('python', malformedPy))
    assert.doesNotThrow(() => analyzeCodeLocally('javascript', malformedJs))
  })

  it('preserves compatibility with legacy IndexedDB history records missing confidence', () => {
    const legacyRecord = {
      id: 'anl_legacy_1',
      timestamp: '2026-12-04T10:00:00.000Z',
      language: 'python',
      status: 'completed',
      statusMessage: 'Done',
      analyzedLines: 1,
      source: 'static',
      severityCounts: { critical: 0, high: 0, medium: 0, low: 0, info: 0 },
      categoryCounts: { bugs: 0, security: 0, quality: 0, suggestions: 0 },
      findings: [
        {
          id: 'py-print-call-L1',
          ruleId: 'py-print-call',
          category: 'quality',
          severity: 'info',
          title: 'print() statement detected',
          line: 1,
          snippet: 'print(1)',
          explanation: 'Direct print call',
          suggestion: 'Use logging',
        },
      ],
    }

    assert.equal(isValidHistoryRecord(legacyRecord), true)
  })
})
