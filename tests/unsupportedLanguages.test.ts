import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { analyzeCodeLocally } from '../src/engine/staticAnalyzer.ts'

describe('Unsupported language handling (Java and C++)', () => {
  it('returns status: unsupported and zero findings for Java', () => {
    const javaSnippet = `public class Main {
  public static void main(String[] args) {
    // eval("x") == NaN
    System.out.println("Hello");
  }
}`

    const report = analyzeCodeLocally('java', javaSnippet)

    assert.equal(report.language, 'java')
    assert.equal(report.status, 'unsupported')
    assert.equal(report.findings.length, 0)
    assert.deepEqual(report.counts, {
      bugs: 0,
      security: 0,
      quality: 0,
      suggestions: 0,
    })
    assert.ok(
      report.statusMessage.toLowerCase().includes('not yet supported'),
      'Expected statusMessage to clearly state Java is not yet supported',
    )
  })

  it('returns status: unsupported and zero findings for C++', () => {
    const cppSnippet = `#include <iostream>
int main() {
  std::cout << "Hello\\n";
  return 0;
}`

    const report = analyzeCodeLocally('cpp', cppSnippet)

    assert.equal(report.language, 'cpp')
    assert.equal(report.status, 'unsupported')
    assert.equal(report.findings.length, 0)
    assert.deepEqual(report.counts, {
      bugs: 0,
      security: 0,
      quality: 0,
      suggestions: 0,
    })
    assert.ok(
      report.statusMessage.toLowerCase().includes('not yet supported'),
      'Expected statusMessage to clearly state C++ is not yet supported',
    )
  })
})
