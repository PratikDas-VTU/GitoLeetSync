import { COMMENT_PREFIXES, LANGUAGE_EXTENSIONS, LEETCODE_BASE_URL } from './constants';
import type {
  DedupeRule,
  Difficulty,
  FolderLayout,
  QuestionMetadata,
  SyncIndexEntry,
  SyncSettings,
} from './types';

export function normalizeLangKey(lang: string): string {
  return lang.trim().toLowerCase().replace(/\s+/g, '');
}

export function getFileExtension(lang: string): string {
  const key = normalizeLangKey(lang);
  return LANGUAGE_EXTENSIONS[key] ?? 'txt';
}

export function padQuestionId(frontendId: string): string {
  const trimmed = frontendId.trim();
  if (/^\d+$/.test(trimmed)) {
    return trimmed.padStart(4, '0');
  }
  return trimmed
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || '0000';
}

export function sanitizeSlug(slug: string): string {
  return slug
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'problem';
}

export function buildSyncIndexKey(
  titleSlug: string,
  lang: string,
  dedupeRule: DedupeRule,
  submissionId: number
): string {
  const normalizedLang = normalizeLangKey(lang);
  if (dedupeRule === 'all_accepted') {
    return `${titleSlug}::${submissionId}`;
  }
  if (dedupeRule === 'fastest_per_problem') {
    return `${titleSlug}`;
  }
  return `${titleSlug}::${normalizedLang}`;
}

export interface TargetFilePaths {
  folderPath: string;
  codePath: string;
  readmePath?: string;
}

export function buildTargetPaths(params: {
  questionFrontendId: string;
  titleSlug: string;
  difficulty: Difficulty;
  lang: string;
  folderLayout: FolderLayout;
  includeProblemReadme: boolean;
  dedupeRule?: DedupeRule;
  submissionId?: number;
}): TargetFilePaths {
  const paddedId = padQuestionId(params.questionFrontendId);
  const slug = sanitizeSlug(params.titleSlug);
  const ext = getFileExtension(params.lang);
  const baseName = `${paddedId}-${slug}`;
  const versionSuffix =
    params.dedupeRule === 'all_accepted' && params.submissionId
      ? `-sub-${params.submissionId}`
      : '';
  const codeFileName = `${baseName}${versionSuffix}.${ext}`;

  if (params.folderLayout === 'flat') {
    return {
      folderPath: params.difficulty,
      codePath: `${params.difficulty}/${codeFileName}`,
    };
  }

  const folderPath =
    params.folderLayout === 'difficulty' ? `${params.difficulty}/${baseName}` : baseName;

  return {
    folderPath,
    codePath: `${folderPath}/${codeFileName}`,
    readmePath: params.includeProblemReadme ? `${folderPath}/README.md` : undefined,
  };
}

export function formatSourceCode(params: {
  code: string;
  lang: string;
  includeHeaderComment: boolean;
  questionFrontendId: string;
  title: string;
  titleSlug: string;
  runtime: string;
  memory: string;
}): string {
  const normalizedCode = params.code.replace(/\r\n/g, '\n').trimEnd() + '\n';
  if (!params.includeHeaderComment) {
    return normalizedCode;
  }

  const ext = getFileExtension(params.lang);
  const prefix = COMMENT_PREFIXES[ext] ?? '// ';
  const lines = [
    `${prefix}${params.questionFrontendId}. ${params.title}`,
    `${prefix}${LEETCODE_BASE_URL}/problems/${params.titleSlug}/`,
    `${prefix}Runtime: ${params.runtime} | Memory: ${params.memory}`,
    '',
  ];
  return `${lines.join('\n')}\n${normalizedCode}`;
}

export interface CommitFormatInput {
  id: string;
  title: string;
  slug: string;
  difficulty: Difficulty;
  runtime: string;
  runtimePct?: number | null;
  memory: string;
  memoryPct?: number | null;
  lang: string;
  langVerbose?: string;
  submissionId?: number;
  totalCorrect?: number | null;
  totalTestcases?: number | null;
  topicTags?: string[];
  acRate?: string;
}

export function formatCommitMessage(
  template: string,
  vars: CommitFormatInput
): string {
  const runtimePctStr =
    typeof vars.runtimePct === 'number' ? `${vars.runtimePct.toFixed(2)}%` : 'N/A';
  const memoryPctStr =
    typeof vars.memoryPct === 'number' ? `${vars.memoryPct.toFixed(2)}%` : 'N/A';

  return template
    .replace(/\{id\}/g, vars.id)
    .replace(/\{title\}/g, vars.title)
    .replace(/\{slug\}/g, vars.slug)
    .replace(/\{difficulty\}/g, vars.difficulty)
    .replace(/\{runtime\}/g, vars.runtime || 'N/A')
    .replace(/\{runtimePct\}/g, runtimePctStr)
    .replace(/\{memory\}/g, vars.memory || 'N/A')
    .replace(/\{memoryPct\}/g, memoryPctStr)
    .replace(/\{lang\}/g, vars.langVerbose || vars.lang)
    .replace(/\s+\(N\/A\)/g, '')
    .trim();
}

export function buildRichCommitMessage(
  template: string,
  vars: CommitFormatInput
): string {
  const subject = formatCommitMessage(template, vars);
  const lines: string[] = [
    `Problem: ${LEETCODE_BASE_URL}/problems/${vars.slug}/`,
  ];

  if (vars.submissionId) {
    lines.push(`Submission: ${LEETCODE_BASE_URL}/submissions/detail/${vars.submissionId}/`);
  }
  lines.push(`Difficulty: ${vars.difficulty}`);
  lines.push(`Language: ${vars.langVerbose || vars.lang}`);

  const runtimeBeat =
    typeof vars.runtimePct === 'number' ? ` (Beats ${vars.runtimePct.toFixed(2)}%)` : '';
  lines.push(`Runtime: ${vars.runtime || 'N/A'}${runtimeBeat}`);

  const memoryBeat =
    typeof vars.memoryPct === 'number' ? ` (Beats ${vars.memoryPct.toFixed(2)}%)` : '';
  lines.push(`Memory: ${vars.memory || 'N/A'}${memoryBeat}`);

  if (
    typeof vars.totalCorrect === 'number' &&
    typeof vars.totalTestcases === 'number' &&
    vars.totalTestcases > 0
  ) {
    lines.push(`Testcases: ${vars.totalCorrect}/${vars.totalTestcases} passed`);
  }
  if (vars.topicTags && vars.topicTags.length > 0) {
    lines.push(`Topics: ${vars.topicTags.join(', ')}`);
  }
  if (vars.acRate) {
    lines.push(`Acceptance Rate: ${vars.acRate}`);
  }

  return `${subject}\n\n${lines.join('\n')}`;
}

export function buildBatchCommitMessage(
  items: Array<{
    id: string;
    title: string;
    difficulty: Difficulty;
    lang: string;
    runtime: string;
  }>
): string {
  const preview = items
    .slice(0, 2)
    .map((item) => `${padQuestionId(item.id)}. ${item.title}`)
    .join(', ');
  const remaining = items.length > 2 ? `, +${items.length - 2} more` : '';
  const subject = `Sync ${items.length} LeetCode solutions (${preview}${remaining}) - GitoLeetSync`;
  const list = items.map(
    (item) =>
      `- [${item.difficulty}] ${padQuestionId(item.id)}. ${item.title} (${item.lang}, ${item.runtime || 'N/A'})`
  );
  return `${subject}\n\n${list.join('\n')}`;
}

const NAMED_ENTITIES: Record<string, string> = {
  '&nbsp;': ' ',
  '&lt;': '<',
  '&gt;': '>',
  '&amp;': '&',
  '&quot;': '"',
  '&#39;': "'",
  '&apos;': "'",
  '&le;': '≤',
  '&ge;': '≥',
  '&ne;': '≠',
  '&rarr;': '→',
  '&larr;': '←',
  '&mdash;': '—',
  '&ndash;': '–',
  '&hellip;': '...',
  '&times;': '×',
};

export function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&[a-zA-Z0-9#]+;/g, (entity) => {
      if (NAMED_ENTITIES[entity]) {
        return NAMED_ENTITIES[entity];
      }
      if (entity.startsWith('&#x') || entity.startsWith('&#X')) {
        const code = Number.parseInt(entity.slice(3, -1), 16);
        return Number.isFinite(code) ? String.fromCodePoint(code) : entity;
      }
      if (entity.startsWith('&#')) {
        const code = Number.parseInt(entity.slice(2, -1), 10);
        return Number.isFinite(code) ? String.fromCodePoint(code) : entity;
      }
      return entity;
    });
}

/**
 * Pure-JS Service-Worker-safe HTML-to-Markdown converter tailored for LeetCode statements.
 * Avoids DOM APIs (`document` / `DOMParser`) which are unavailable in Chrome MV3 service workers.
 */
export function htmlToMarkdown(html: string): string {
  if (!html.trim()) {
    return '';
  }

  let md = html.replace(/\r\n/g, '\n');

  // Preserve <pre> code blocks cleanly first
  const preBlocks: string[] = [];
  md = md.replace(/<pre[^>]*>([\s\S]*?)<\/pre>/gi, (_match, inner: string) => {
    const cleaned = decodeHtmlEntities(inner.replace(/<[^>]+>/g, '')).trim();
    const token = `__GLS_PRE_BLOCK_${preBlocks.length}__`;
    preBlocks.push(`\n\`\`\`text\n${cleaned}\n\`\`\`\n`);
    return token;
  });

  // Links and images
  md = md.replace(
    /<a[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi,
    (_m, href: string, text: string) => `[${text.replace(/<[^>]+>/g, '').trim()}](${href})`
  );
  md = md.replace(/<img[^>]*src=["']([^"']+)["'][^>]*>/gi, (_m, src: string) => `![Problem diagram](${src})`);

  // Subscripts/superscripts before code tags so <code>10<sup>4</sup></code> becomes `10^4`
  md = md.replace(/<sup[^>]*>([\s\S]*?)<\/sup>/gi, (_m, inner: string) => `^${inner}`);
  md = md.replace(/<sub[^>]*>([\s\S]*?)<\/sub>/gi, (_m, inner: string) => `_${inner}`);

  // Inline formatting
  md = md.replace(/<code[^>]*>([\s\S]*?)<\/code>/gi, (_m, inner: string) => {
    const cleaned = decodeHtmlEntities(inner.replace(/<[^>]+>/g, '')).replace(/`/g, "'");
    return `\`${cleaned}\``;
  });
  md = md.replace(/<(strong|b)[^>]*>([\s\S]*?)<\/\1>/gi, (_m, _t, inner: string) => `**${inner}**`);
  md = md.replace(/<(em|i)[^>]*>([\s\S]*?)<\/\1>/gi, (_m, _t, inner: string) => `*${inner}*`);

  // Headings & block elements
  md = md.replace(/<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi, (_m, lvl: string, inner: string) => {
    const hashes = '#'.repeat(Math.min(6, Math.max(1, Number(lvl))));
    return `\n${hashes} ${inner.trim()}\n`;
  });
  md = md.replace(/<blockquote[^>]*>([\s\S]*?)<\/blockquote>/gi, (_m, inner: string) => {
    const lines = inner
      .replace(/<[^>]+>/g, '')
      .split('\n')
      .map((line) => `> ${line.trim()}`)
      .join('\n');
    return `\n${lines}\n`;
  });

  // Lists
  md = md.replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, (_m, inner: string) => {
    return `\n- ${inner.replace(/\n+/g, ' ').trim()}`;
  });
  md = md.replace(/<\/?(ul|ol)[^>]*>/gi, '\n');

  // Paragraphs & line breaks
  md = md.replace(/<br\s*\/?>/gi, '\n');
  md = md.replace(/<\/p>/gi, '\n\n');
  md = md.replace(/<p[^>]*>/gi, '');

  // Strip any remaining HTML tags
  md = md.replace(/<[^>]+>/g, '');
  md = decodeHtmlEntities(md);

  // Trim indentation outside pre-formatted blocks before restoring <pre>
  md = md
    .split('\n')
    .map((line) => line.trim())
    .join('\n');

  // Restore <pre> blocks
  preBlocks.forEach((block, index) => {
    md = md.replace(`__GLS_PRE_BLOCK_${index}__`, block);
  });

  return md
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export interface SubmissionReadmeMeta {
  submissionId: number;
  lang: string;
  runtime: string;
  runtimePercentile?: number | null;
  memory: string;
  memoryPercentile?: number | null;
  totalCorrect?: number | null;
  totalTestcases?: number | null;
  timestamp?: number;
}

export function buildProblemReadme(
  question: QuestionMetadata,
  submission?: SubmissionReadmeMeta
): string {
  const url = `${LEETCODE_BASE_URL}/problems/${question.titleSlug}/`;
  const tags =
    question.topicTags.length > 0
      ? question.topicTags.map((t) => `\`${t.name}\``).join(' · ')
      : '_None_';

  const body = question.contentHtml
    ? htmlToMarkdown(question.contentHtml)
    : question.isPaidOnly
      ? '_Problem statement requires a LeetCode Premium subscription._'
      : '_Problem statement unavailable._';

  const headerMeta = [
    `**Difficulty:** ${question.difficulty}  `,
    ...(question.acRate ? [`**Acceptance Rate:** ${question.acRate}  `] : []),
    `**Topics:** ${tags}`,
  ];

  const sections: string[] = [
    `# [${question.questionFrontendId}. ${question.title}](${url})`,
    '',
    ...headerMeta,
  ];

  if (submission) {
    const runtimeBeat =
      typeof submission.runtimePercentile === 'number'
        ? ` (Beats ${submission.runtimePercentile.toFixed(2)}%)`
        : '';
    const memoryBeat =
      typeof submission.memoryPercentile === 'number'
        ? ` (Beats ${submission.memoryPercentile.toFixed(2)}%)`
        : '';
    const testcases =
      typeof submission.totalCorrect === 'number' &&
      typeof submission.totalTestcases === 'number' &&
      submission.totalTestcases > 0
        ? `${submission.totalCorrect}/${submission.totalTestcases}`
        : 'All passed';
    const subUrl = `${LEETCODE_BASE_URL}/submissions/detail/${submission.submissionId}/`;
    const solvedDate = submission.timestamp
      ? new Date(submission.timestamp * 1000).toISOString().slice(0, 10)
      : 'Latest';

    sections.push(
      '',
      '### Solution Performance',
      '',
      '| Language | Runtime | Memory | Testcases | Solved | Submission |',
      '| :---: | :---: | :---: | :---: | :---: | :---: |',
      `| ${submission.lang} | ${submission.runtime || 'N/A'}${runtimeBeat} | ${submission.memory || 'N/A'}${memoryBeat} | ${testcases} | ${solvedDate} | [View](${subUrl}) |`
    );
  }

  sections.push('', '---', '', body);

  if (question.hints && question.hints.length > 0) {
    sections.push('', '---', '', '### Hints');
    question.hints.forEach((hint, idx) => {
      sections.push(
        '',
        `<details>`,
        `<summary>Hint ${idx + 1}</summary>`,
        '',
        htmlToMarkdown(hint),
        '',
        `</details>`
      );
    });
  }

  if (question.similarQuestions && question.similarQuestions.length > 0) {
    sections.push('', '### Similar Problems', '');
    for (const sim of question.similarQuestions) {
      sections.push(
        `- [${sim.title}](${LEETCODE_BASE_URL}/problems/${sim.titleSlug}/) (${sim.difficulty})`
      );
    }
  }

  sections.push('');
  return sections.join('\n');
}

const ROOT_START_MARKER = '<!-- GITOLEETSYNC:START -->';
const ROOT_END_MARKER = '<!-- GITOLEETSYNC:END -->';

export function buildRootReadme(
  existingContent: string | null,
  syncIndex: Record<string, SyncIndexEntry>,
  repoFullName: string
): string {
  const entries = Object.values(syncIndex);
  const uniqueProblems = new Map<string, SyncIndexEntry>();

  for (const entry of entries) {
    const existing = uniqueProblems.get(entry.titleSlug);
    if (!existing || entry.timestamp > existing.timestamp) {
      uniqueProblems.set(entry.titleSlug, entry);
    }
  }

  const sorted = [...uniqueProblems.values()].sort((a, b) => {
    const numA = Number.parseInt(a.questionFrontendId, 10);
    const numB = Number.parseInt(b.questionFrontendId, 10);
    if (!Number.isNaN(numA) && !Number.isNaN(numB) && numA !== numB) {
      return numA - numB;
    }
    return a.questionFrontendId.localeCompare(b.questionFrontendId);
  });

  let easy = 0;
  let medium = 0;
  let hard = 0;
  for (const item of sorted) {
    if (item.difficulty === 'Easy') easy += 1;
    else if (item.difficulty === 'Medium') medium += 1;
    else if (item.difficulty === 'Hard') hard += 1;
  }

  const tableRows = sorted.map((item) => {
    const lcUrl = `${LEETCODE_BASE_URL}/problems/${item.titleSlug}/`;
    const fileLink = `[Code](./${item.codePath})`;
    return `| ${item.questionFrontendId} | [${item.title}](${lcUrl}) | ${item.difficulty} | ${item.lang} | ${item.runtime} | ${item.memory || 'N/A'} | ${fileLink} |`;
  });

  const generatedBlock = [
    ROOT_START_MARKER,
    `## LeetCode Progress (${repoFullName})`,
    '',
    `| Total Solved | Easy | Medium | Hard |`,
    `| :---: | :---: | :---: | :---: |`,
    `| **${sorted.length}** | ${easy} | ${medium} | ${hard} |`,
    '',
    '| # | Problem | Difficulty | Language | Runtime | Memory | Solution |',
    '| :---: | :--- | :---: | :---: | :---: | :---: | :---: |',
    ...tableRows,
    ROOT_END_MARKER,
  ].join('\n');

  if (!existingContent || !existingContent.trim()) {
    return [
      '# LeetCode Solutions',
      '',
      'Automatically synced with **GitoLeetSync**.',
      '',
      generatedBlock,
      '',
    ].join('\n');
  }

  const startIdx = existingContent.indexOf(ROOT_START_MARKER);
  const endIdx = existingContent.indexOf(ROOT_END_MARKER);
  if (startIdx !== -1 && endIdx !== -1 && endIdx > startIdx) {
    const before = existingContent.slice(0, startIdx).trimEnd();
    const after = existingContent.slice(endIdx + ROOT_END_MARKER.length).trimStart();
    return [before, generatedBlock, after].filter(Boolean).join('\n\n') + '\n';
  }

  return `${existingContent.trimEnd()}\n\n${generatedBlock}\n`;
}

export function previewFolderTree(settings: Pick<SyncSettings, 'folderLayout' | 'includeProblemReadme'>): string[] {
  const sample = buildTargetPaths({
    questionFrontendId: '1',
    titleSlug: 'two-sum',
    difficulty: 'Easy',
    lang: 'python3',
    folderLayout: settings.folderLayout,
    includeProblemReadme: settings.includeProblemReadme,
  });

  const paths = [sample.codePath];
  if (sample.readmePath) {
    paths.push(sample.readmePath);
  }
  return paths;
}
