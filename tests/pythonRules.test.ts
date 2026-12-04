import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { analyzePythonLines } from '../src/engine/pythonRules.ts'

describe('Python static analysis rules', () => {
  it('detects mutable default arguments', () => {
    const code = `def append_item(item: str, bucket: list[str] = []) -> list[str]:
    bucket.append(item)
    return bucket`

    const findings = analyzePythonLines(code.split('\n'))
    const match = findings.find((f) => f.ruleId === 'py-mutable-default-arg')

    assert.ok(match, 'Expected py-mutable-default-arg to be detected')
    assert.equal(match.line, 1)
    assert.equal(match.category, 'bugs')
    assert.equal(match.severity, 'high')
  })

  it('detects bare except clauses', () => {
    const code = `def parse_int(raw: str) -> int:
    try:
        return int(raw)
    except:
        return 0`

    const findings = analyzePythonLines(code.split('\n'))
    const match = findings.find((f) => f.ruleId === 'py-bare-except')

    assert.ok(match, 'Expected py-bare-except to be detected')
    assert.equal(match.line, 4)
    assert.equal(match.category, 'bugs')
    assert.equal(match.severity, 'medium')
  })

  it('detects eval() and exec() calls', () => {
    const code = `def run_dynamic(expr: str, stmt: str) -> None:
    value = eval(expr)
    exec(stmt)`

    const findings = analyzePythonLines(code.split('\n'))
    const evalExecFindings = findings.filter(
      (f) => f.ruleId === 'py-eval-exec',
    )

    assert.equal(evalExecFindings.length, 2)
    assert.equal(evalExecFindings[0].line, 2)
    assert.equal(evalExecFindings[0].category, 'security')
    assert.equal(evalExecFindings[0].severity, 'critical')
    assert.equal(evalExecFindings[1].line, 3)
  })

  it('detects hardcoded secrets', () => {
    const code = `API_KEY = "sk-live-secret-example-value"`

    const findings = analyzePythonLines(code.split('\n'))
    const match = findings.find((f) => f.ruleId === 'py-hardcoded-secret')

    assert.ok(match, 'Expected py-hardcoded-secret to be detected')
    assert.equal(match.line, 1)
    assert.equal(match.category, 'security')
    assert.equal(match.severity, 'critical')
  })

  it('detects wildcard imports', () => {
    const code = `from math import *`

    const findings = analyzePythonLines(code.split('\n'))
    const match = findings.find((f) => f.ruleId === 'py-wildcard-import')

    assert.ok(match, 'Expected py-wildcard-import to be detected')
    assert.equal(match.line, 1)
    assert.equal(match.category, 'quality')
    assert.equal(match.severity, 'medium')
  })

  it('produces zero findings for clean Python code', () => {
    const cleanCode = `import os


def add_numbers(a: int, b: int) -> int:
    return a + b


def load_key() -> str | None:
    return os.environ.get("API_KEY")`

    const findings = analyzePythonLines(cleanCode.split('\n'))
    assert.equal(findings.length, 0)
  })

  it('does not false-positive on comments, docstrings, or string literals', () => {
    const codeWithCommentsAndStrings = `# eval(x) exec(y) from math import * except:
"""
def bad(items=[]):
    eval("1 + 1")
"""
sample = "eval(x) exec(y) == None from os import *"
def safe_fn(x: str) -> str:
    return x`

    const findings = analyzePythonLines(codeWithCommentsAndStrings.split('\n'))
    assert.equal(findings.length, 0)
  })
})
