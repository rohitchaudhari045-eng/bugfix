import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { analyzeJavaScriptLines } from '../src/engine/jsRules.ts'

const REGRESSION_SNIPPET = `function calculate(value) {
  var result = eval(value);
  console.log(result);
  return result == NaN;
}`

describe('JavaScript static analysis rules', () => {
  it('detects eval(), var, console.log(), and NaN equality in the test snippet', () => {
    const findings = analyzeJavaScriptLines(REGRESSION_SNIPPET.split('\n'))

    const ruleIds = findings.map((finding) => finding.ruleId)

    assert.ok(
      ruleIds.includes('js-eval-function'),
      'Expected js-eval-function to be detected',
    )
    assert.ok(
      ruleIds.includes('js-var-declaration'),
      'Expected js-var-declaration to be detected',
    )
    assert.ok(
      ruleIds.includes('js-console-log'),
      'Expected js-console-log to be detected',
    )
    assert.ok(
      ruleIds.includes('js-nan-comparison'),
      'Expected js-nan-comparison to be detected',
    )

    const evalFinding = findings.find((f) => f.ruleId === 'js-eval-function')
    assert.ok(evalFinding)
    assert.equal(evalFinding.line, 2)
    assert.equal(evalFinding.severity, 'critical')
    assert.equal(evalFinding.category, 'security')
    assert.ok(
      !evalFinding.suggestion.toLowerCase().includes('ast.literal_eval'),
      'JavaScript eval() suggestion must not mention Python ast.literal_eval()',
    )
    assert.ok(
      evalFinding.suggestion.includes('JSON.parse()'),
      'JavaScript eval() suggestion should recommend JSON.parse()',
    )

    const varFinding = findings.find((f) => f.ruleId === 'js-var-declaration')
    assert.ok(varFinding)
    assert.equal(varFinding.line, 2)
    assert.equal(varFinding.category, 'quality')

    const consoleFinding = findings.find((f) => f.ruleId === 'js-console-log')
    assert.ok(consoleFinding)
    assert.equal(consoleFinding.line, 3)
    assert.equal(consoleFinding.category, 'quality')

    const nanFinding = findings.find((f) => f.ruleId === 'js-nan-comparison')
    assert.ok(nanFinding)
    assert.equal(nanFinding.line, 4)
    assert.equal(nanFinding.category, 'bugs')
    assert.ok(nanFinding.suggestion.includes('Number.isNaN'))
  })

  it('does not false-positive on comments, string literals, or clean modern JS', () => {
    const cleanCode = `// var x = eval("1"); console.log(x == NaN);
const message = "var result = eval(value); console.log(result == NaN);";
const parsed = JSON.parse('{"ok": true}');
const isInvalid = Number.isNaN(Number(parsed));
export { isInvalid, message };`

    const findings = analyzeJavaScriptLines(cleanCode.split('\n'))
    assert.equal(findings.length, 0)
  })
})
