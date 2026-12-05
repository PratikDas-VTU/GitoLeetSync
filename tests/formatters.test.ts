import { describe, expect, it } from 'vitest';
import {
  buildBatchCommitMessage,
  buildProblemReadme,
  buildRichCommitMessage,
  buildRootReadme,
  buildTargetPaths,
  formatCommitMessage,
  formatSourceCode,
  htmlToMarkdown,
  padQuestionId,
} from '../src/shared/formatters';
import type { SyncIndexEntry } from '../src/shared/types';

describe('formatters', () => {
  it('pads numeric problem IDs to 4 digits', () => {
    expect(padQuestionId('1')).toBe('0001');
    expect(padQuestionId('42')).toBe('0042');
    expect(padQuestionId('1234')).toBe('1234');
    expect(padQuestionId('LCR 001')).toBe('lcr-001');
  });

  it('builds numbered, difficulty, and flat paths cleanly', () => {
    expect(
      buildTargetPaths({
        questionFrontendId: '1',
        titleSlug: 'two-sum',
        difficulty: 'Easy',
        lang: 'python3',
        folderLayout: 'numbered',
        includeProblemReadme: true,
      })
    ).toEqual({
      folderPath: '0001-two-sum',
      codePath: '0001-two-sum/0001-two-sum.py',
      readmePath: '0001-two-sum/README.md',
    });

    expect(
      buildTargetPaths({
        questionFrontendId: '15',
        titleSlug: '3sum',
        difficulty: 'Medium',
        lang: 'cpp',
        folderLayout: 'difficulty',
        includeProblemReadme: false,
      })
    ).toEqual({
      folderPath: 'Medium/0015-3sum',
      codePath: 'Medium/0015-3sum/0015-3sum.cpp',
      readmePath: undefined,
    });

    expect(
      buildTargetPaths({
        questionFrontendId: '4',
        titleSlug: 'median-of-two-sorted-arrays',
        difficulty: 'Hard',
        lang: 'typescript',
        folderLayout: 'flat',
        includeProblemReadme: true,
        dedupeRule: 'all_accepted',
        submissionId: 998877,
      })
    ).toEqual({
      folderPath: 'Hard',
      codePath: 'Hard/0004-median-of-two-sorted-arrays-sub-998877.ts',
    });
  });

  it('converts LeetCode HTML statements to Markdown without DOM APIs', () => {
    const html = `
      <p>Given an array of integers <code>nums</code> &amp; an integer <code>target</code>.</p>
      <p><strong>Example 1:</strong></p>
      <pre><strong>Input:</strong> nums = [2,7,11,15], target = 9
<strong>Output:</strong> [0,1]</pre>
      <ul><li><code>2 &le; nums.length &le; 10<sup>4</sup></code></li></ul>
    `;
    const md = htmlToMarkdown(html);
    expect(md).toContain('Given an array of integers `nums` & an integer `target`.');
    expect(md).toContain('**Example 1:**');
    expect(md).toContain('```text\nInput: nums = [2,7,11,15], target = 9');
    expect(md).toContain('- `2 ≤ nums.length ≤ 10^4`');
  });

  it('generates problem README and preserves custom text around root README markers', () => {
    const readme = buildProblemReadme({
      questionId: '1',
      questionFrontendId: '1',
      title: 'Two Sum',
      titleSlug: 'two-sum',
      difficulty: 'Easy',
      contentHtml: '<p>Find two numbers.</p>',
      topicTags: [{ name: 'Array', slug: 'array' }, { name: 'Hash Table', slug: 'hash-table' }],
      isPaidOnly: false,
    });
    expect(readme).toContain('# [1. Two Sum](https://leetcode.com/problems/two-sum/)');
    expect(readme).toContain('`Array` · `Hash Table`');

    const index: Record<string, SyncIndexEntry> = {
      'two-sum::python3': {
        key: 'two-sum::python3',
        submissionId: 101,
        questionFrontendId: '1',
        title: 'Two Sum',
        titleSlug: 'two-sum',
        difficulty: 'Easy',
        lang: 'python3',
        codePath: '0001-two-sum/0001-two-sum.py',
        runtime: '32 ms',
        memory: '17.2 MB',
        timestamp: 1700000000,
        syncedAt: 1700000100,
      },
    };

    const existing = '# My DSA Repo\n\nCustom intro.\n\n<!-- GITOLEETSYNC:START -->\nold\n<!-- GITOLEETSYNC:END -->\n\nCustom footer.';
    const updated = buildRootReadme(existing, index, 'user/dsa');
    expect(updated).toContain('# My DSA Repo');
    expect(updated).toContain('Custom intro.');
    expect(updated).toContain('Custom footer.');
    expect(updated).not.toContain('\nold\n');
    expect(updated).toContain('| **1** | 1 | 0 | 0 |');
    expect(updated).toContain('[Two Sum](https://leetcode.com/problems/two-sum/)');
  });

  it('formats commit messages and optional source code headers', () => {
    expect(
      formatCommitMessage(
        'Time: {runtime} ({runtimePct}), Space: {memory} ({memoryPct}) - GitoLeetSync',
        {
          id: '1',
          title: 'Two Sum',
          slug: 'two-sum',
          difficulty: 'Easy',
          runtime: '44 ms',
          runtimePct: 91.234,
          memory: '16.5 MB',
          memoryPct: null,
          lang: 'python3',
        }
      )
    ).toBe('Time: 44 ms (91.23%), Space: 16.5 MB - GitoLeetSync');

    const code = formatSourceCode({
      code: 'class Solution:\n    pass\r\n',
      lang: 'python3',
      includeHeaderComment: true,
      questionFrontendId: '1',
      title: 'Two Sum',
      titleSlug: 'two-sum',
      runtime: '44 ms',
      memory: '16.5 MB',
    });
    expect(code.startsWith('# 1. Two Sum\n')).toBe(true);
    expect(code).not.toContain('\r\n');
  });

  it('builds rich multi-line commit messages, batch summaries, and enriched READMEs', () => {
    const rich = buildRichCommitMessage(
      '[{difficulty}] {id}. {title} ({lang}) - {runtime} ({runtimePct}), {memory} ({memoryPct})',
      {
        id: '1',
        title: 'Two Sum',
        slug: 'two-sum',
        difficulty: 'Easy',
        runtime: '2 ms',
        runtimePct: 98.5,
        memory: '44.1 MB',
        memoryPct: 72.1,
        lang: 'java',
        langVerbose: 'Java',
        submissionId: 123456,
        totalCorrect: 63,
        totalTestcases: 63,
        topicTags: ['Array', 'Hash Table'],
        acRate: '54.2%',
      }
    );

    expect(rich).toContain('[Easy] 1. Two Sum (Java) - 2 ms (98.50%), 44.1 MB (72.10%)');
    expect(rich).toContain('Problem: https://leetcode.com/problems/two-sum/');
    expect(rich).toContain('Submission: https://leetcode.com/submissions/detail/123456/');
    expect(rich).toContain('Testcases: 63/63 passed');
    expect(rich).toContain('Topics: Array, Hash Table');
    expect(rich).toContain('Acceptance Rate: 54.2%');

    const batch = buildBatchCommitMessage([
      { id: '258', title: 'Add Digits', difficulty: 'Easy', lang: 'Java', runtime: '1 ms' },
      { id: '645', title: 'Set Mismatch', difficulty: 'Easy', lang: 'Java', runtime: '2 ms' },
    ]);
    expect(batch).toContain('Sync 2 LeetCode solutions (0258. Add Digits, 0645. Set Mismatch) - GitoLeetSync');
    expect(batch).toContain('- [Easy] 0258. Add Digits (Java, 1 ms)');

    const enrichedReadme = buildProblemReadme(
      {
        questionId: '1',
        questionFrontendId: '1',
        title: 'Two Sum',
        titleSlug: 'two-sum',
        difficulty: 'Easy',
        contentHtml: '<p>Find two numbers.</p>',
        topicTags: [{ name: 'Array', slug: 'array' }],
        isPaidOnly: false,
        acRate: '54.2%',
        hints: ['Use a <code>hash map</code>.'],
        similarQuestions: [{ title: '3Sum', titleSlug: '3sum', difficulty: 'Medium' }],
      },
      {
        submissionId: 123456,
        lang: 'Java',
        runtime: '2 ms',
        runtimePercentile: 98.5,
        memory: '44.1 MB',
        memoryPercentile: 72.1,
        totalCorrect: 63,
        totalTestcases: 63,
        timestamp: 1700000000,
      }
    );
    expect(enrichedReadme).toContain('**Acceptance Rate:** 54.2%');
    expect(enrichedReadme).toContain('### Solution Performance');
    expect(enrichedReadme).toContain('| Java | 2 ms (Beats 98.50%) | 44.1 MB (Beats 72.10%) | 63/63 |');
    expect(enrichedReadme).toContain('<summary>Hint 1</summary>');
    expect(enrichedReadme).toContain('Use a `hash map`.');
    expect(enrichedReadme).toContain('[3Sum](https://leetcode.com/problems/3sum/) (Medium)');
  });
});
