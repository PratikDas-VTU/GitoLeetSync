import {
  ALARM_NAMES,
  INITIAL_BACKFILL_JOB,
  RATE_LIMITS,
} from '../shared/constants';
import {
  buildBatchCommitMessage,
  buildProblemReadme,
  buildRichCommitMessage,
  buildRootReadme,
  buildSyncIndexKey,
  buildTargetPaths,
  formatSourceCode,
  padQuestionId,
  sanitizeSlug,
  type CommitFormatInput,
} from '../shared/formatters';
import {
  appendActivityItems,
  cacheQuestionMetadata,
  getAuthState,
  getBackfillJob,
  getLastSeenSubmissionId,
  getQuestionCache,
  getRepoInfo,
  getSettings,
  getSyncIndex,
  setBackfillJob,
  setLastCatchUpAt,
  setLastSeenSubmissionId,
  setLeetCodeUser,
  setSyncIndex,
  upsertSyncIndexEntries,
} from '../shared/storage';
import type {
  BackfillCandidate,
  BackfillJobState,
  Difficulty,
  LiveSyncPayload,
  QuestionMetadata,
  SubmissionDetail,
  SyncActivityItem,
  SyncIndexEntry,
} from '../shared/types';
import {
  GitHubClient,
  GitHubRateLimitError,
  type FileUploadSpec,
} from '../lib/github/client';
import {
  deduplicateSubmissions,
  LeetCodeClient,
  RateLimitError,
  sleep,
} from '../lib/leetcode/client';

export type BroadcastListener = (event: { type: 'STATE_UPDATED' }) => void;

export class SyncEngine {
  private leetcode: LeetCodeClient;
  private backfillRunning = false;
  private catchUpRunning = false;
  private pauseRequested = false;
  private cancelRequested = false;
  private listeners = new Set<BroadcastListener>();
  private liveSyncLocks = new Map<
    number,
    Promise<{
      ok: boolean;
      alreadySynced?: boolean;
      commitUrl?: string;
      fileUrl?: string;
      codePath?: string;
      error?: string;
    }>
  >();
  private recentlySyncedLiveIds = new Set<number>();

  constructor(leetcode = new LeetCodeClient()) {
    this.leetcode = leetcode;
  }

  subscribe(listener: BroadcastListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notifyUpdated(): void {
    for (const listener of this.listeners) {
      try {
        listener({ type: 'STATE_UPDATED' });
      } catch {
        // Ignore disconnected listeners
      }
    }
  }

  private async getAuthenticatedClients(): Promise<{
    github: GitHubClient;
    owner: string;
    repo: string;
    branch: string;
    repoFullName: string;
  }> {
    const [auth, repo] = await Promise.all([getAuthState(), getRepoInfo()]);
    if (!auth) {
      throw new Error('GitHub account is not connected.');
    }
    if (!repo) {
      throw new Error('No target GitHub repository selected.');
    }
    return {
      github: new GitHubClient(auth.token),
      owner: repo.owner,
      repo: repo.name,
      branch: repo.defaultBranch || 'main',
      repoFullName: repo.fullName,
    };
  }

  async refreshLeetCodeUser() {
    const status = await this.leetcode.getUserStatus();
    await setLeetCodeUser(status);
    this.notifyUpdated();
    return status;
  }

  async getOrFetchQuestion(titleSlug: string, requireEnriched = false): Promise<QuestionMetadata> {
    const cache = await getQuestionCache();
    const cached = cache[titleSlug];
    if (cached && (!requireEnriched || cached.hints !== undefined)) {
      return cached;
    }
    const fresh = await this.leetcode.fetchQuestionMetadata(titleSlug);
    await cacheQuestionMetadata(fresh);
    return fresh;
  }

  private async fetchDetailWithRetry(submissionId: number): Promise<SubmissionDetail> {
    try {
      return await this.leetcode.fetchSubmissionDetails(submissionId);
    } catch {
      await sleep(1500);
      return await this.leetcode.fetchSubmissionDetails(submissionId);
    }
  }

  async syncSingleSubmission(payload: LiveSyncPayload): Promise<{
    ok: boolean;
    alreadySynced?: boolean;
    commitUrl?: string;
    fileUrl?: string;
    codePath?: string;
    error?: string;
  }> {
    if (payload.source !== 'manual') {
      if (this.recentlySyncedLiveIds.has(payload.submissionId)) {
        return { ok: true, alreadySynced: true };
      }
      const existingLock = this.liveSyncLocks.get(payload.submissionId);
      if (existingLock) {
        return existingLock;
      }
    }

    const promise = this.performSyncSingleSubmission(payload);
    if (payload.source !== 'manual') {
      this.liveSyncLocks.set(payload.submissionId, promise);
    }

    try {
      const res = await promise;
      if (res.ok && payload.source !== 'manual') {
        this.recentlySyncedLiveIds.add(payload.submissionId);
      }
      return res;
    } finally {
      this.liveSyncLocks.delete(payload.submissionId);
    }
  }

  async checkAndSyncSubmissionIfAccepted(
    submissionId: number,
    titleSlug?: string
  ): Promise<{
    ok: boolean;
    alreadySynced?: boolean;
    skipped?: boolean;
    commitUrl?: string;
    fileUrl?: string;
    codePath?: string;
    error?: string;
  }> {
    if (this.recentlySyncedLiveIds.has(submissionId) || this.liveSyncLocks.has(submissionId)) {
      return { ok: true, alreadySynced: true };
    }

    const existingIndex = await getSyncIndex();
    if (Object.values(existingIndex).some((entry) => entry.submissionId === submissionId)) {
      this.recentlySyncedLiveIds.add(submissionId);
      return { ok: true, alreadySynced: true };
    }

    const [auth, repo] = await Promise.all([getAuthState(), getRepoInfo()]);
    if (!auth || !repo) {
      return { ok: false, skipped: true };
    }

    let detail: SubmissionDetail;
    try {
      detail = await this.leetcode.fetchSubmissionDetails(submissionId);
      if (detail.statusCode !== 10) {
        // Judging may still be finishing if called immediately after /check/
        await sleep(2000);
        detail = await this.leetcode.fetchSubmissionDetails(submissionId);
      }
    } catch {
      return { ok: false, skipped: true };
    }

    if (detail.statusCode !== 10) {
      return { ok: false, skipped: true };
    }

    return this.syncSingleSubmission({
      submissionId,
      titleSlug: detail.question.titleSlug || titleSlug || '',
      code: detail.code,
      lang: detail.lang,
      source: 'live',
    });
  }

  private async performSyncSingleSubmission(payload: LiveSyncPayload): Promise<{
    ok: boolean;
    alreadySynced?: boolean;
    commitUrl?: string;
    fileUrl?: string;
    codePath?: string;
    error?: string;
  }> {
    try {
      const { github, owner, repo, branch, repoFullName } = await this.getAuthenticatedClients();
      const settings = await getSettings();

      const detail = await this.fetchDetailWithRetry(payload.submissionId);
      const slug = detail.question.titleSlug || payload.titleSlug;
      const question = await this.getOrFetchQuestion(slug, true);

      const frontendId = question.questionFrontendId || detail.question.questionFrontendId || detail.question.questionId;
      const difficulty: Difficulty = question.difficulty || detail.question.difficulty || 'Medium';
      const lang = detail.lang || payload.lang || 'txt';
      const code = detail.code || payload.code || '';

      if (!code.trim()) {
        throw new Error('Submission source code was empty.');
      }

      const paths = buildTargetPaths({
        questionFrontendId: frontendId,
        titleSlug: slug,
        difficulty,
        lang,
        folderLayout: settings.folderLayout,
        includeProblemReadme: settings.includeProblemReadme,
        dedupeRule: settings.dedupeRule,
        submissionId: detail.id,
      });

      const formattedCode = formatSourceCode({
        code,
        lang,
        includeHeaderComment: settings.includeSubmissionHeaderComment,
        questionFrontendId: frontendId,
        title: question.title,
        titleSlug: slug,
        runtime: detail.runtimeDisplay || 'N/A',
        memory: detail.memoryDisplay || 'N/A',
      });

      const files: FileUploadSpec[] = [{ path: paths.codePath, content: formattedCode }];

      if (paths.readmePath) {
        files.push({
          path: paths.readmePath,
          content: buildProblemReadme(question, {
            submissionId: detail.id,
            lang: detail.langVerbose || lang,
            runtime: detail.runtimeDisplay || 'N/A',
            runtimePercentile: detail.runtimePercentile,
            memory: detail.memoryDisplay || 'N/A',
            memoryPercentile: detail.memoryPercentile,
            totalCorrect: detail.totalCorrect,
            totalTestcases: detail.totalTestcases,
            timestamp: detail.timestamp,
          }),
        });
      }

      if (detail.notes.trim() && settings.folderLayout !== 'flat') {
        files.push({
          path: `${paths.folderPath}/NOTES.md`,
          content: `# Notes — ${frontendId}. ${question.title}\n\n${detail.notes.trim()}\n`,
        });
      }

      const indexKey = buildSyncIndexKey(slug, lang, settings.dedupeRule, detail.id);
      const newEntry: SyncIndexEntry = {
        key: indexKey,
        submissionId: detail.id,
        questionFrontendId: frontendId,
        title: question.title,
        titleSlug: slug,
        difficulty,
        lang,
        codePath: paths.codePath,
        readmePath: paths.readmePath,
        runtime: detail.runtimeDisplay || 'N/A',
        memory: detail.memoryDisplay || 'N/A',
        timestamp: detail.timestamp,
        syncedAt: Date.now(),
      };

      const nextIndex = await upsertSyncIndexEntries([newEntry]);

      if (settings.updateRootReadme) {
        const existingRoot = await github.fetchTextFile(owner, repo, branch, 'README.md');
        files.push({
          path: 'README.md',
          content: buildRootReadme(existingRoot, nextIndex, repoFullName),
        });
      }

      const commitMessage = buildRichCommitMessage(settings.commitMessageTemplate, {
        id: padQuestionId(frontendId),
        title: question.title,
        slug,
        difficulty,
        runtime: detail.runtimeDisplay || 'N/A',
        runtimePct: detail.runtimePercentile,
        memory: detail.memoryDisplay || 'N/A',
        memoryPct: detail.memoryPercentile,
        lang,
        langVerbose: detail.langVerbose || lang,
        submissionId: detail.id,
        totalCorrect: detail.totalCorrect,
        totalTestcases: detail.totalTestcases,
        topicTags: question.topicTags.map((t) => t.name),
        acRate: question.acRate,
      });

      const commitResult = await github.commitFilesBatch({
        owner,
        repo,
        branch,
        files,
        message: commitMessage,
      });

      newEntry.commitSha = commitResult.commitSha;
      await upsertSyncIndexEntries([newEntry]);

      const lastSeen = await getLastSeenSubmissionId();
      if (!lastSeen || detail.id > lastSeen) {
        await setLastSeenSubmissionId(detail.id);
      }

      const fileUrl = `https://github.com/${owner}/${repo}/blob/${encodeURIComponent(branch)}/${paths.codePath}`;
      const activityItem: SyncActivityItem = {
        id: `${detail.id}-${Date.now()}`,
        submissionId: detail.id,
        questionFrontendId: frontendId,
        title: question.title,
        titleSlug: slug,
        difficulty,
        lang,
        runtime: detail.runtimeDisplay || 'N/A',
        memory: detail.memoryDisplay || 'N/A',
        status: 'synced',
        source: payload.source,
        commitUrl: commitResult.commitUrl,
        fileUrl,
        timestamp: Date.now(),
      };

      await appendActivityItems([activityItem]);
      if (payload.source === 'live') {
        void this.refreshLeetCodeUser().catch(() => null);
      }
      this.notifyUpdated();

      return {
        ok: true,
        commitUrl: commitResult.commitUrl,
        fileUrl,
        codePath: paths.codePath,
      };
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'Unknown sync error';
      await appendActivityItems([
        {
          id: `${payload.submissionId}-${Date.now()}`,
          submissionId: payload.submissionId,
          questionFrontendId: '?',
          title: payload.titleSlug,
          titleSlug: payload.titleSlug,
          difficulty: 'Medium',
          lang: payload.lang ?? 'unknown',
          runtime: 'N/A',
          memory: 'N/A',
          status: 'failed',
          source: payload.source,
          error: errorMessage,
          timestamp: Date.now(),
        },
      ]);
      this.notifyUpdated();
      return { ok: false, error: errorMessage };
    }
  }

  async runCatchUpCheck(): Promise<{ synced: number; checked: number; error?: string }> {
    if (this.catchUpRunning || this.backfillRunning) {
      return { synced: 0, checked: 0 };
    }
    this.catchUpRunning = true;

    try {
      const auth = await getAuthState();
      const repo = await getRepoInfo();
      if (!auth || !repo) {
        return { synced: 0, checked: 0 };
      }

      const lastSeenId = await getLastSeenSubmissionId();
      const recent = await this.leetcode.fetchRecentGlobalSubmissions(3, lastSeenId);
      const settings = await getSettings();
      const deduped = deduplicateSubmissions(recent, settings.dedupeRule);
      const syncIndex = await getSyncIndex();

      const missing = deduped.filter((sub) => {
        const key = buildSyncIndexKey(sub.titleSlug, sub.lang, settings.dedupeRule, sub.id);
        const existing = syncIndex[key];
        return !existing || existing.submissionId < sub.id;
      });

      let synced = 0;
      for (const sub of missing) {
        const res = await this.syncSingleSubmission({
          submissionId: sub.id,
          titleSlug: sub.titleSlug,
          lang: sub.lang,
          source: 'catchup',
        });
        if (res.ok) {
          synced += 1;
        }
      }

      const newestId = recent.reduce((max, item) => Math.max(max, item.id), lastSeenId ?? 0);
      if (newestId > 0) {
        await setLastSeenSubmissionId(newestId);
      }

      await setLastCatchUpAt(Date.now());
      this.notifyUpdated();
      return { synced, checked: recent.length };
    } catch (err) {
      return {
        synced: 0,
        checked: 0,
        error: err instanceof Error ? err.message : 'Catch-up check failed.',
      };
    } finally {
      this.catchUpRunning = false;
    }
  }

  async scanBacklog(): Promise<BackfillJobState> {
    if (this.backfillRunning) {
      return getBackfillJob();
    }

    this.cancelRequested = false;
    const { github, owner, repo, branch } = await this.getAuthenticatedClients();
    const settings = await getSettings();

    const scanningState: BackfillJobState = {
      ...INITIAL_BACKFILL_JOB,
      status: 'scanning',
      statusMessage: 'Checking existing files in GitHub repository...',
      startedAt: Date.now(),
    };
    await setBackfillJob(scanningState);
    this.notifyUpdated();

    try {
      const [repoPaths, lcStatus] = await Promise.all([
        github.fetchRepoFilePaths(owner, repo, branch),
        this.refreshLeetCodeUser(),
      ]);

      if (!lcStatus.isSignedIn) {
        throw new Error('Please sign in to leetcode.com in your browser first.');
      }

      await setBackfillJob({
        ...scanningState,
        statusMessage: 'Fetching list of solved LeetCode problems...',
      });
      this.notifyUpdated();

      const solvedQuestions = await this.leetcode.fetchAllSolvedQuestions((fetched, total) => {
        void setBackfillJob({
          ...scanningState,
          statusMessage: `Found ${fetched} of ${total} solved problems...`,
        }).then(() => this.notifyUpdated());
      });

      const syncIndex = await getSyncIndex();
      const candidates: BackfillCandidate[] = [];
      let totalAcceptedSubmissions = 0;
      let afterDeduplication = 0;
      let alreadyInRepo = 0;

      for (let i = 0; i < solvedQuestions.length; i += 1) {
        if (this.cancelRequested) {
          const cancelled: BackfillJobState = {
            ...INITIAL_BACKFILL_JOB,
            status: 'idle',
            statusMessage: 'Scan cancelled.',
          };
          await setBackfillJob(cancelled);
          this.notifyUpdated();
          return cancelled;
        }

        const q = solvedQuestions[i]!;
        const paddedId = padQuestionId(q.frontendQuestionId);
        const slug = sanitizeSlug(q.titleSlug);
        const folderPrefix =
          settings.folderLayout === 'difficulty'
            ? `${q.difficulty}/${paddedId}-${slug}/`
            : settings.folderLayout === 'flat'
              ? `${q.difficulty}/${paddedId}-${slug}.`
              : `${paddedId}-${slug}/`;

        const existsInRepoTree = [...repoPaths].some((path) => path.startsWith(folderPrefix));
        const hasIndexEntry = Object.values(syncIndex).some((entry) => entry.titleSlug === q.titleSlug);

        // Fast skip if repo already contains this problem (unless user wants all accepted versions)
        if (settings.dedupeRule !== 'all_accepted' && (existsInRepoTree || hasIndexEntry)) {
          alreadyInRepo += 1;
          afterDeduplication += 1;
          totalAcceptedSubmissions += 1;
          await setBackfillJob({
            ...scanningState,
            statusMessage: `Scanning ${i + 1}/${solvedQuestions.length} (${q.frontendQuestionId}. ${q.title} — already synced)`,
          });
          this.notifyUpdated();
          continue;
        }

        await setBackfillJob({
          ...scanningState,
          statusMessage: `Scanning submissions ${i + 1}/${solvedQuestions.length}: ${q.frontendQuestionId}. ${q.title}`,
        });
        this.notifyUpdated();

        const subs = await this.leetcode.fetchQuestionSubmissions(q.titleSlug);
        const accepted = subs.filter((s) => s.statusDisplay.trim().toLowerCase() === 'accepted');
        totalAcceptedSubmissions += accepted.length;

        const deduped = deduplicateSubmissions(accepted, settings.dedupeRule);
        afterDeduplication += deduped.length;

        for (const sub of deduped) {
          const paths = buildTargetPaths({
            questionFrontendId: q.frontendQuestionId,
            titleSlug: q.titleSlug,
            difficulty: q.difficulty,
            lang: sub.lang,
            folderLayout: settings.folderLayout,
            includeProblemReadme: settings.includeProblemReadme,
            dedupeRule: settings.dedupeRule,
            submissionId: sub.id,
          });

          if (repoPaths.has(paths.codePath)) {
            alreadyInRepo += 1;
            continue;
          }

          candidates.push({
            submissionId: sub.id,
            questionFrontendId: q.frontendQuestionId,
            title: q.title,
            titleSlug: q.titleSlug,
            difficulty: q.difficulty,
            lang: sub.lang,
            runtime: sub.runtime,
            memory: sub.memory,
            timestamp: sub.timestamp,
            codePath: paths.codePath,
            status: 'pending',
          });
        }
      }

      // Sort chronologically (oldest first) for clean git history
      candidates.sort((a, b) => a.timestamp - b.timestamp);

      const readyJob: BackfillJobState = {
        status: 'ready',
        scanSummary: {
          scannedAt: Date.now(),
          totalSolvedProblems: solvedQuestions.length,
          totalAcceptedSubmissions,
          afterDeduplication,
          alreadyInRepo,
          toUploadCount: candidates.length,
        },
        items: candidates,
        processedCount: 0,
        syncedCount: 0,
        failedCount: 0,
        skippedCount: alreadyInRepo,
        cooldownUntil: null,
        statusMessage:
          candidates.length > 0
            ? `Scan complete: ${candidates.length} submission(s) ready to upload (${alreadyInRepo} already in repo).`
            : `Everything is already synced! (${alreadyInRepo} solved problems in repo).`,
        lastError: null,
        startedAt: scanningState.startedAt,
        updatedAt: Date.now(),
      };

      await setBackfillJob(readyJob);
      this.notifyUpdated();
      return readyJob;
    } catch (err) {
      const errJob: BackfillJobState = {
        ...scanningState,
        status: 'error',
        lastError: err instanceof Error ? err.message : 'Backlog scan failed.',
        statusMessage: 'Scan failed. See error details below.',
      };
      await setBackfillJob(errJob);
      this.notifyUpdated();
      return errJob;
    }
  }

  async startBackfill(retryFailedOnly = false): Promise<void> {
    if (this.backfillRunning) return;
    this.backfillRunning = true;
    this.pauseRequested = false;
    this.cancelRequested = false;

    const runStartedAt = Date.now();

    try {
      const { github, owner, repo, branch, repoFullName } = await this.getAuthenticatedClients();
      const settings = await getSettings();
      const job = await getBackfillJob();

      job.items = job.items.map((item) => {
        if (item.status === 'fetching' || item.status === 'committing') {
          return { ...item, status: 'pending' };
        }
        if (retryFailedOnly && item.status === 'failed') {
          return { ...item, status: 'pending', error: undefined };
        }
        return item;
      });
      this.recomputeCounts(job);

      job.status = 'running';
      job.cooldownUntil = null;
      job.lastError = null;
      job.statusMessage = 'Starting historical backfill...';
      await setBackfillJob(job);
      this.notifyUpdated();

      if (settings.commitMode === 'batched') {
        await this.runBatchedBackfill(job, github, owner, repo, branch, repoFullName, runStartedAt);
      } else {
        await this.runIndividualBackfill(
          job,
          github,
          owner,
          repo,
          branch,
          repoFullName,
          runStartedAt,
          settings.commitMode === 'backdated'
        );
      }
    } catch (err) {
      const job = await getBackfillJob();
      for (const item of job.items) {
        if (item.status === 'fetching' || item.status === 'committing') {
          item.status = 'pending';
        }
      }
      this.recomputeCounts(job);
      if (err instanceof RateLimitError || err instanceof GitHubRateLimitError) {
        const waitMs = Math.min(err.retryAfterMs, 120_000);
        job.status = 'cooldown';
        job.cooldownUntil = Date.now() + waitMs;
        job.statusMessage = `Rate limit cooldown (${Math.ceil(waitMs / 1000)}s). Will resume automatically.`;
        job.lastError = err.message;
        await setBackfillJob(job);
        this.notifyUpdated();
        if (typeof chrome !== 'undefined' && chrome.alarms) {
          chrome.alarms.create(ALARM_NAMES.BACKFILL_RESUME, {
            delayInMinutes: Math.max(0.5, waitMs / 60_000),
          });
        }
      } else {
        job.status = 'error';
        job.lastError = err instanceof Error ? err.message : 'Backfill error';
        job.statusMessage = 'Backfill paused due to an error.';
        await setBackfillJob(job);
        this.notifyUpdated();
      }
    } finally {
      this.backfillRunning = false;
    }
  }

  private async runBatchedBackfill(
    job: BackfillJobState,
    github: GitHubClient,
    owner: string,
    repo: string,
    branch: string,
    repoFullName: string,
    runStartedAt: number
  ): Promise<void> {
    const settings = await getSettings();
    const batchSize = Math.max(1, Math.min(100, settings.batchSize || 25));

    while (true) {
      if (this.pauseRequested || this.cancelRequested) {
        await this.handleInterrupt(job);
        return;
      }

      if (Date.now() - runStartedAt > RATE_LIMITS.MAX_SINGLE_EVENT_MS) {
        await this.yieldForMv3Timeout(job);
        return;
      }

      const pendingBatch = job.items.filter((i) => i.status === 'pending').slice(0, batchSize);
      if (pendingBatch.length === 0) {
        break;
      }

      const filesToCommit: FileUploadSpec[] = [];
      const stagedEntries: SyncIndexEntry[] = [];
      const succeededItems: BackfillCandidate[] = [];
      const commitInputs: CommitFormatInput[] = [];

      for (const candidate of pendingBatch) {
        if (this.pauseRequested || this.cancelRequested) {
          break;
        }

        candidate.status = 'fetching';
        job.statusMessage = `Fetching ${candidate.questionFrontendId}. ${candidate.title} (${candidate.lang})...`;
        await setBackfillJob(job);
        this.notifyUpdated();

        try {
          const [detail, question] = await Promise.all([
            this.fetchDetailWithRetry(candidate.submissionId),
            this.getOrFetchQuestion(candidate.titleSlug),
          ]);

          const paths = buildTargetPaths({
            questionFrontendId: candidate.questionFrontendId,
            titleSlug: candidate.titleSlug,
            difficulty: candidate.difficulty,
            lang: candidate.lang,
            folderLayout: settings.folderLayout,
            includeProblemReadme: settings.includeProblemReadme,
            dedupeRule: settings.dedupeRule,
            submissionId: candidate.submissionId,
          });

          const formattedCode = formatSourceCode({
            code: detail.code,
            lang: candidate.lang,
            includeHeaderComment: settings.includeSubmissionHeaderComment,
            questionFrontendId: candidate.questionFrontendId,
            title: candidate.title,
            titleSlug: candidate.titleSlug,
            runtime: detail.runtimeDisplay || candidate.runtime || 'N/A',
            memory: detail.memoryDisplay || candidate.memory || 'N/A',
          });

          filesToCommit.push({ path: paths.codePath, content: formattedCode });
          if (paths.readmePath) {
            filesToCommit.push({
              path: paths.readmePath,
              content: buildProblemReadme(question, {
                submissionId: candidate.submissionId,
                lang: detail.langVerbose || candidate.lang,
                runtime: detail.runtimeDisplay || candidate.runtime || 'N/A',
                runtimePercentile: detail.runtimePercentile,
                memory: detail.memoryDisplay || candidate.memory || 'N/A',
                memoryPercentile: detail.memoryPercentile,
                totalCorrect: detail.totalCorrect,
                totalTestcases: detail.totalTestcases,
                timestamp: detail.timestamp || candidate.timestamp,
              }),
            });
          }

          if (detail.notes.trim() && settings.folderLayout !== 'flat') {
            filesToCommit.push({
              path: `${paths.folderPath}/NOTES.md`,
              content: `# Notes — ${candidate.questionFrontendId}. ${candidate.title}\n\n${detail.notes.trim()}\n`,
            });
          }

          const key = buildSyncIndexKey(
            candidate.titleSlug,
            candidate.lang,
            settings.dedupeRule,
            candidate.submissionId
          );

          stagedEntries.push({
            key,
            submissionId: candidate.submissionId,
            questionFrontendId: candidate.questionFrontendId,
            title: candidate.title,
            titleSlug: candidate.titleSlug,
            difficulty: candidate.difficulty,
            lang: candidate.lang,
            codePath: paths.codePath,
            readmePath: paths.readmePath,
            runtime: detail.runtimeDisplay || candidate.runtime || 'N/A',
            memory: detail.memoryDisplay || candidate.memory || 'N/A',
            timestamp: detail.timestamp || candidate.timestamp,
            syncedAt: Date.now(),
          });

          commitInputs.push({
            id: padQuestionId(candidate.questionFrontendId),
            title: candidate.title,
            slug: candidate.titleSlug,
            difficulty: candidate.difficulty,
            runtime: detail.runtimeDisplay || candidate.runtime || 'N/A',
            runtimePct: detail.runtimePercentile,
            memory: detail.memoryDisplay || candidate.memory || 'N/A',
            memoryPct: detail.memoryPercentile,
            lang: candidate.lang,
            langVerbose: detail.langVerbose || candidate.lang,
            submissionId: candidate.submissionId,
            totalCorrect: detail.totalCorrect,
            totalTestcases: detail.totalTestcases,
            topicTags: question.topicTags.map((t) => t.name),
            acRate: question.acRate,
          });

          succeededItems.push(candidate);
        } catch (err) {
          if (err instanceof RateLimitError) {
            candidate.status = 'pending';
            throw err;
          }
          candidate.status = 'failed';
          candidate.error = err instanceof Error ? err.message : 'Failed to fetch submission';
        }
      }

      if (filesToCommit.length > 0) {
        for (const item of succeededItems) {
          item.status = 'committing';
        }

        const currentIndex = await getSyncIndex();
        const previewIndex = { ...currentIndex };
        for (const e of stagedEntries) {
          previewIndex[e.key] = e;
        }

        if (settings.updateRootReadme) {
          const existingRoot = await github.fetchTextFile(owner, repo, branch, 'README.md');
          filesToCommit.push({
            path: 'README.md',
            content: buildRootReadme(existingRoot, previewIndex, repoFullName),
          });
        }

        job.statusMessage = `Committing batch of ${succeededItems.length} solution(s) to GitHub...`;
        await setBackfillJob(job);
        this.notifyUpdated();

        const batchCommitMsg =
          succeededItems.length === 1 && commitInputs[0]
            ? buildRichCommitMessage(settings.commitMessageTemplate, commitInputs[0])
            : buildBatchCommitMessage(
                commitInputs.map((c) => ({
                  id: c.id,
                  title: c.title,
                  difficulty: c.difficulty,
                  lang: c.langVerbose || c.lang,
                  runtime: c.runtime,
                }))
              );

        const result = await github.commitFilesBatch({
          owner,
          repo,
          branch,
          files: filesToCommit,
          message: batchCommitMsg,
          onBlobProgress: async (done, total) => {
            job.statusMessage = `Uploading blobs to GitHub (${done}/${total})...`;
            await setBackfillJob(job);
            this.notifyUpdated();
          },
        });

        for (const entry of stagedEntries) {
          entry.commitSha = result.commitSha;
        }
        await upsertSyncIndexEntries(stagedEntries);

        const activities: SyncActivityItem[] = succeededItems.map((item) => ({
          id: `${item.submissionId}-${Date.now()}`,
          submissionId: item.submissionId,
          questionFrontendId: item.questionFrontendId,
          title: item.title,
          titleSlug: item.titleSlug,
          difficulty: item.difficulty,
          lang: item.lang,
          runtime: item.runtime,
          memory: item.memory,
          status: 'synced',
          source: 'backfill',
          commitUrl: result.commitUrl,
          fileUrl: `https://github.com/${owner}/${repo}/blob/${encodeURIComponent(branch)}/${item.codePath}`,
          timestamp: Date.now(),
        }));
        await appendActivityItems(activities);

        for (const item of succeededItems) {
          item.status = 'synced';
          item.commitUrl = result.commitUrl;
        }
      }

      this.recomputeCounts(job);
      await setBackfillJob(job);
      this.notifyUpdated();
    }

    await this.finalizeJob(job);
  }

  private async runIndividualBackfill(
    job: BackfillJobState,
    github: GitHubClient,
    owner: string,
    repo: string,
    branch: string,
    repoFullName: string,
    runStartedAt: number,
    backdateCommits: boolean
  ): Promise<void> {
    const settings = await getSettings();

    while (true) {
      if (this.pauseRequested || this.cancelRequested) {
        await this.handleInterrupt(job);
        return;
      }

      if (Date.now() - runStartedAt > RATE_LIMITS.MAX_SINGLE_EVENT_MS) {
        await this.yieldForMv3Timeout(job);
        return;
      }

      const candidate = job.items.find((i) => i.status === 'pending');
      if (!candidate) {
        break;
      }

      candidate.status = 'fetching';
      job.statusMessage = `Fetching ${candidate.questionFrontendId}. ${candidate.title}...`;
      await setBackfillJob(job);
      this.notifyUpdated();

      try {
        const [detail, question] = await Promise.all([
          this.fetchDetailWithRetry(candidate.submissionId),
          this.getOrFetchQuestion(candidate.titleSlug),
        ]);

        const paths = buildTargetPaths({
          questionFrontendId: candidate.questionFrontendId,
          titleSlug: candidate.titleSlug,
          difficulty: candidate.difficulty,
          lang: candidate.lang,
          folderLayout: settings.folderLayout,
          includeProblemReadme: settings.includeProblemReadme,
          dedupeRule: settings.dedupeRule,
          submissionId: candidate.submissionId,
        });

        const formattedCode = formatSourceCode({
          code: detail.code,
          lang: candidate.lang,
          includeHeaderComment: settings.includeSubmissionHeaderComment,
          questionFrontendId: candidate.questionFrontendId,
          title: candidate.title,
          titleSlug: candidate.titleSlug,
          runtime: detail.runtimeDisplay || candidate.runtime || 'N/A',
          memory: detail.memoryDisplay || candidate.memory || 'N/A',
        });

        const files: FileUploadSpec[] = [{ path: paths.codePath, content: formattedCode }];
        if (paths.readmePath) {
          files.push({
            path: paths.readmePath,
            content: buildProblemReadme(question, {
              submissionId: candidate.submissionId,
              lang: detail.langVerbose || candidate.lang,
              runtime: detail.runtimeDisplay || candidate.runtime || 'N/A',
              runtimePercentile: detail.runtimePercentile,
              memory: detail.memoryDisplay || candidate.memory || 'N/A',
              memoryPercentile: detail.memoryPercentile,
              totalCorrect: detail.totalCorrect,
              totalTestcases: detail.totalTestcases,
              timestamp: detail.timestamp || candidate.timestamp,
            }),
          });
        }

        if (detail.notes.trim() && settings.folderLayout !== 'flat') {
          files.push({
            path: `${paths.folderPath}/NOTES.md`,
            content: `# Notes — ${candidate.questionFrontendId}. ${candidate.title}\n\n${detail.notes.trim()}\n`,
          });
        }

        candidate.status = 'committing';
        job.statusMessage = `Committing ${candidate.questionFrontendId}. ${candidate.title} (${new Date(candidate.timestamp * 1000).toLocaleDateString()})...`;
        await setBackfillJob(job);
        this.notifyUpdated();

        const commitMessage = buildRichCommitMessage(settings.commitMessageTemplate, {
          id: padQuestionId(candidate.questionFrontendId),
          title: candidate.title,
          slug: candidate.titleSlug,
          difficulty: candidate.difficulty,
          runtime: detail.runtimeDisplay || candidate.runtime || 'N/A',
          runtimePct: detail.runtimePercentile,
          memory: detail.memoryDisplay || candidate.memory || 'N/A',
          memoryPct: detail.memoryPercentile,
          lang: candidate.lang,
          langVerbose: detail.langVerbose || candidate.lang,
          submissionId: candidate.submissionId,
          totalCorrect: detail.totalCorrect,
          totalTestcases: detail.totalTestcases,
          topicTags: question.topicTags.map((t) => t.name),
          acRate: question.acRate,
        });

        const result = await github.commitFilesBatch({
          owner,
          repo,
          branch,
          files,
          message: commitMessage,
          authorDateIso: backdateCommits
            ? new Date((detail.timestamp || candidate.timestamp) * 1000).toISOString()
            : undefined,
        });

        const entry: SyncIndexEntry = {
          key: buildSyncIndexKey(
            candidate.titleSlug,
            candidate.lang,
            settings.dedupeRule,
            candidate.submissionId
          ),
          submissionId: candidate.submissionId,
          questionFrontendId: candidate.questionFrontendId,
          title: candidate.title,
          titleSlug: candidate.titleSlug,
          difficulty: candidate.difficulty,
          lang: candidate.lang,
          codePath: paths.codePath,
          readmePath: paths.readmePath,
          runtime: detail.runtimeDisplay || candidate.runtime || 'N/A',
          memory: detail.memoryDisplay || candidate.memory || 'N/A',
          timestamp: detail.timestamp || candidate.timestamp,
          commitSha: result.commitSha,
          syncedAt: Date.now(),
        };

        await upsertSyncIndexEntries([entry]);
        candidate.status = 'synced';
        candidate.commitUrl = result.commitUrl;
      } catch (err) {
        if (err instanceof RateLimitError || err instanceof GitHubRateLimitError) {
          candidate.status = 'pending';
          throw err;
        }
        candidate.status = 'failed';
        candidate.error = err instanceof Error ? err.message : 'Backdated commit failed';
      }

      this.recomputeCounts(job);
      await setBackfillJob(job);
      this.notifyUpdated();
    }

    if (settings.updateRootReadme && job.syncedCount > 0) {
      const existingRoot = await github.fetchTextFile(owner, repo, branch, 'README.md');
      const index = await getSyncIndex();
      await github.commitFilesBatch({
        owner,
        repo,
        branch,
        files: [{ path: 'README.md', content: buildRootReadme(existingRoot, index, repoFullName) }],
        message: 'docs: update LeetCode progress README - GitoLeetSync',
      });
    }

    await this.finalizeJob(job);
  }

  private recomputeCounts(job: BackfillJobState): void {
    let synced = 0;
    let failed = 0;
    let processed = 0;
    for (const item of job.items) {
      if (item.status === 'synced') {
        synced += 1;
        processed += 1;
      } else if (item.status === 'failed') {
        failed += 1;
        processed += 1;
      }
    }
    job.syncedCount = synced;
    job.failedCount = failed;
    job.processedCount = processed;
  }

  private async handleInterrupt(job: BackfillJobState): Promise<void> {
    for (const item of job.items) {
      if (item.status === 'fetching' || item.status === 'committing') {
        item.status = 'pending';
      }
    }
    this.recomputeCounts(job);

    if (this.cancelRequested) {
      job.status = 'idle';
      job.statusMessage = 'Backfill cancelled.';
    } else {
      job.status = 'paused';
      job.statusMessage = `Paused at ${job.processedCount}/${job.items.length} items.`;
    }
    await setBackfillJob(job);
    this.notifyUpdated();
  }

  private async yieldForMv3Timeout(job: BackfillJobState): Promise<void> {
    job.status = 'cooldown';
    job.cooldownUntil = Date.now() + 30_000;
    job.statusMessage = 'Checkpointing progress to avoid Chrome MV3 timeout; resuming in 30s...';
    await setBackfillJob(job);
    this.notifyUpdated();

    if (typeof chrome !== 'undefined' && chrome.alarms) {
      chrome.alarms.create(ALARM_NAMES.BACKFILL_RESUME, { delayInMinutes: 0.5 });
    }
  }

  private async finalizeJob(job: BackfillJobState): Promise<void> {
    this.recomputeCounts(job);
    job.status = 'completed';
    job.cooldownUntil = null;
    job.statusMessage =
      job.failedCount > 0
        ? `Finished with ${job.syncedCount} synced and ${job.failedCount} failed.`
        : `Completed! Synced ${job.syncedCount} historical submission(s).`;
    await setBackfillJob(job);
    this.notifyUpdated();
  }

  pauseBackfill(): void {
    this.pauseRequested = true;
  }

  cancelBackfill(): void {
    this.cancelRequested = true;
  }

  async reindexRepo(): Promise<{ indexedCount: number }> {
    const { github, owner, repo, branch } = await this.getAuthenticatedClients();
    const paths = await github.fetchRepoFilePaths(owner, repo, branch);
    const existingIndex = await getSyncIndex();
    const nextIndex: Record<string, SyncIndexEntry> = { ...existingIndex };

    const pattern = /^(?:(Easy|Medium|Hard)\/)?(\d{4})-([a-z0-9-]+)\/(?:\2-\3)(?:-sub-(\d+))?\.([a-z0-9]+)$/;
    const flatPattern = /^(Easy|Medium|Hard)\/(\d{4})-([a-z0-9-]+)(?:-sub-(\d+))?\.([a-z0-9]+)$/;

    for (const filePath of paths) {
      const match = filePath.match(pattern) ?? filePath.match(flatPattern);
      if (!match) continue;

      const diff = (match[1] as Difficulty | undefined) ?? 'Medium';
      const id = String(Number.parseInt(match[2]!, 10));
      const slug = match[3]!;
      const subId = match[4] ? Number.parseInt(match[4], 10) : 0;
      const ext = match[5]!;
      const key = subId ? `${slug}::${subId}` : `${slug}::${ext}`;

      if (!nextIndex[key]) {
        nextIndex[key] = {
          key,
          submissionId: subId,
          questionFrontendId: id,
          title: slug
            .split('-')
            .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
            .join(' '),
          titleSlug: slug,
          difficulty: diff,
          lang: ext,
          codePath: filePath,
          runtime: 'N/A',
          memory: 'N/A',
          timestamp: 0,
          syncedAt: Date.now(),
        };
      }
    }

    await setSyncIndex(nextIndex);
    this.notifyUpdated();
    return { indexedCount: Object.keys(nextIndex).length };
  }
}
