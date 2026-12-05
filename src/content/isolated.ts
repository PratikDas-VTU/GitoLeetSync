import type { LiveSyncPayload, PageProxyFetchRequest, ShowSyncToastMessage } from '../shared/types';

interface AcceptedEventDetail {
  submissionId: number;
  titleSlug: string;
  code?: string;
  lang?: string;
}

class ToastHost {
  private container: HTMLDivElement;
  private shadow: ShadowRoot;
  private toastEl: HTMLDivElement;
  private dismissTimer: number | null = null;

  constructor() {
    this.container = document.createElement('div');
    this.container.id = 'gitoleetsync-toast-host';
    this.shadow = this.container.attachShadow({ mode: 'open' });

    const style = document.createElement('style');
    style.textContent = `
      .gls-toast {
        position: fixed;
        right: 20px;
        bottom: 20px;
        z-index: 2147483647;
        min-width: 260px;
        max-width: 360px;
        background: #161b22;
        color: #e6edf3;
        border: 1px solid #30363d;
        border-radius: 10px;
        padding: 12px 14px;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        font-size: 13px;
        box-shadow: 0 10px 30px rgba(0, 0, 0, 0.45);
        display: none;
        align-items: center;
        gap: 10px;
      }
      .gls-toast.visible { display: flex; }
      .gls-dot {
        width: 9px;
        height: 9px;
        border-radius: 50%;
        flex-shrink: 0;
        background: #ffc01e;
      }
      .gls-toast.success .gls-dot { background: #00b8a3; }
      .gls-toast.error .gls-dot { background: #ef4743; }
      .gls-body { flex: 1; line-height: 1.35; }
      .gls-title { font-weight: 600; font-size: 13px; }
      .gls-sub { font-size: 12px; color: #8b949e; margin-top: 2px; word-break: break-word; }
      .gls-actions { display: flex; gap: 8px; align-items: center; margin-top: 6px; }
      .gls-link, .gls-btn {
        font-size: 12px;
        font-weight: 600;
        color: #58a6ff;
        text-decoration: none;
        background: none;
        border: none;
        padding: 0;
        cursor: pointer;
      }
      .gls-close {
        background: none;
        border: none;
        color: #8b949e;
        cursor: pointer;
        font-size: 16px;
        line-height: 1;
        padding: 2px 4px;
      }
    `;

    this.toastEl = document.createElement('div');
    this.toastEl.className = 'gls-toast';
    this.shadow.appendChild(style);
    this.shadow.appendChild(this.toastEl);

    const mount = () => {
      if (!document.body.contains(this.container)) {
        document.body.appendChild(this.container);
      }
    };
    if (document.body) mount();
    else window.addEventListener('DOMContentLoaded', mount, { once: true });
  }

  show(params: {
    variant: 'loading' | 'success' | 'error';
    title: string;
    subtitle?: string;
    linkUrl?: string;
    linkLabel?: string;
    onRetry?: () => void;
    autoHideMs?: number;
  }) {
    if (this.dismissTimer !== null) {
      window.clearTimeout(this.dismissTimer);
      this.dismissTimer = null;
    }

    this.toastEl.className = `gls-toast visible ${params.variant}`;
    this.toastEl.innerHTML = '';

    const dot = document.createElement('div');
    dot.className = 'gls-dot';

    const body = document.createElement('div');
    body.className = 'gls-body';

    const titleEl = document.createElement('div');
    titleEl.className = 'gls-title';
    titleEl.textContent = params.title;
    body.appendChild(titleEl);

    if (params.subtitle) {
      const subEl = document.createElement('div');
      subEl.className = 'gls-sub';
      subEl.textContent = params.subtitle;
      body.appendChild(subEl);
    }

    if (params.linkUrl || params.onRetry) {
      const actions = document.createElement('div');
      actions.className = 'gls-actions';

      if (params.linkUrl) {
        const a = document.createElement('a');
        a.className = 'gls-link';
        a.href = params.linkUrl;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.textContent = params.linkLabel ?? 'View on GitHub ↗';
        actions.appendChild(a);
      }

      if (params.onRetry) {
        const retry = document.createElement('button');
        retry.className = 'gls-btn';
        retry.textContent = 'Retry Sync';
        retry.onclick = params.onRetry;
        actions.appendChild(retry);
      }

      body.appendChild(actions);
    }

    const closeBtn = document.createElement('button');
    closeBtn.className = 'gls-close';
    closeBtn.textContent = '×';
    closeBtn.title = 'Dismiss';
    closeBtn.onclick = () => {
      this.toastEl.className = 'gls-toast';
    };

    this.toastEl.appendChild(dot);
    this.toastEl.appendChild(body);
    this.toastEl.appendChild(closeBtn);

    if (params.autoHideMs && params.autoHideMs > 0) {
      this.dismissTimer = window.setTimeout(() => {
        this.toastEl.className = 'gls-toast';
      }, params.autoHideMs);
    }
  }
}

const toast = new ToastHost();
const triggeredSubmissionIds = new Set<number>();
let lastSubmitIntentAt = 0;

function triggerBackgroundSync(payload: LiveSyncPayload) {
  if (payload.source !== 'manual') {
    if (triggeredSubmissionIds.has(payload.submissionId)) return;
    triggeredSubmissionIds.add(payload.submissionId);
  }

  toast.show({
    variant: 'loading',
    title: 'GitoLeetSync',
    subtitle: `Pushing ${payload.titleSlug} (#${payload.submissionId}) to GitHub...`,
  });

  chrome.runtime.sendMessage(
    { type: 'LIVE_SUBMISSION_ACCEPTED', payload },
    (response: {
      ok?: boolean;
      data?: { ok: boolean; commitUrl?: string; fileUrl?: string; codePath?: string; error?: string };
      error?: string;
    }) => {
      if (chrome.runtime.lastError) {
        toast.show({
          variant: 'error',
          title: 'GitoLeetSync Error',
          subtitle: chrome.runtime.lastError.message,
          onRetry: () => triggerBackgroundSync({ ...payload, source: 'manual' }),
        });
        return;
      }

      const result = response?.data;
      if (response?.ok && result?.ok) {
        toast.show({
          variant: 'success',
          title: 'Synced to GitHub',
          subtitle: result.codePath ?? payload.titleSlug,
          linkUrl: result.fileUrl ?? result.commitUrl,
          linkLabel: 'Open in GitHub ↗',
          autoHideMs: 5000,
        });
      } else {
        toast.show({
          variant: 'error',
          title: 'GitHub Sync Failed',
          subtitle: result?.error ?? response?.error ?? 'Check your GitHub connection in extension popup.',
          onRetry: () => triggerBackgroundSync({ ...payload, source: 'manual' }),
        });
      }
    }
  );
}

function triggerCheckIfAccepted(submissionId: number, titleSlug: string) {
  if (triggeredSubmissionIds.has(submissionId)) return;
  triggeredSubmissionIds.add(submissionId);

  chrome.runtime.sendMessage(
    { type: 'CHECK_SUBMISSION_IF_ACCEPTED', submissionId, titleSlug },
    (response: {
      ok?: boolean;
      data?: {
        ok: boolean;
        alreadySynced?: boolean;
        skipped?: boolean;
        commitUrl?: string;
        fileUrl?: string;
        codePath?: string;
        error?: string;
      };
    }) => {
      if (chrome.runtime.lastError || !response?.ok || !response.data) return;
      const result = response.data;
      if (result.skipped || result.alreadySynced) return;
      if (result.ok) {
        toast.show({
          variant: 'success',
          title: 'Synced to GitHub',
          subtitle: result.codePath ?? titleSlug,
          linkUrl: result.fileUrl ?? result.commitUrl,
          linkLabel: 'Open in GitHub ↗',
          autoHideMs: 5000,
        });
      } else if (result.error) {
        toast.show({
          variant: 'error',
          title: 'GitHub Sync Failed',
          subtitle: result.error,
          onRetry: () => triggerBackgroundSync({ submissionId, titleSlug, source: 'manual' }),
        });
      }
    }
  );
}

// Track explicit Submit intent (button click or Ctrl/Cmd+Enter) for DOM/URL fallback
document.addEventListener(
  'click',
  (event) => {
    const target = event.target as HTMLElement | null;
    const btn = target?.closest('button');
    if (!btn) return;
    const locator = btn.getAttribute('data-e2e-locator') ?? '';
    const text = (btn.textContent ?? '').trim().toLowerCase();
    if (locator === 'console-submit-button' || text === 'submit') {
      lastSubmitIntentAt = Date.now();
    }
  },
  true
);

document.addEventListener(
  'keydown',
  (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
      lastSubmitIntentAt = Date.now();
    }
  },
  true
);

window.addEventListener('GITOLEET_SUBMISSION_ACCEPTED', (event: Event) => {
  const detail = (event as CustomEvent<AcceptedEventDetail>).detail;
  if (!detail?.submissionId || !detail?.titleSlug) return;

  triggerBackgroundSync({
    submissionId: detail.submissionId,
    titleSlug: detail.titleSlug,
    code: detail.code,
    lang: detail.lang,
    source: 'live',
  });
});

// Inject a floating "Sync This Submission" pill when viewing a specific submission URL on LeetCode
function parseSubmissionContextFromUrl(): { titleSlug: string; submissionId: number } | null {
  const path = window.location.pathname;
  const problemSubMatch = path.match(/^\/problems\/([a-z0-9-]+)\/submissions\/(\d+)/i);
  if (problemSubMatch) {
    return {
      titleSlug: problemSubMatch[1]!,
      submissionId: Number(problemSubMatch[2]),
    };
  }
  return null;
}

let manualButtonHost: HTMLDivElement | null = null;
let lastUrlChecked = '';

function updateManualSyncButton() {
  if (window.location.href === lastUrlChecked && manualButtonHost) return;
  lastUrlChecked = window.location.href;

  const ctx = parseSubmissionContextFromUrl();
  if (!ctx || !Number.isFinite(ctx.submissionId)) {
    if (manualButtonHost) {
      manualButtonHost.style.display = 'none';
    }
    return;
  }

  if (!manualButtonHost) {
    manualButtonHost = document.createElement('div');
    manualButtonHost.id = 'gitoleetsync-manual-btn-host';
    const shadow = manualButtonHost.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = `
      .gls-manual-btn {
        position: fixed;
        right: 20px;
        bottom: 76px;
        z-index: 2147483646;
        display: inline-flex;
        align-items: center;
        gap: 7px;
        background: #21262d;
        color: #e6edf3;
        border: 1px solid #30363d;
        border-radius: 999px;
        padding: 8px 14px;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        font-size: 12px;
        font-weight: 600;
        cursor: pointer;
        box-shadow: 0 6px 20px rgba(0, 0, 0, 0.35);
        transition: border-color 0.15s, background 0.15s;
      }
      .gls-manual-btn:hover {
        border-color: #00b8a3;
        background: #2b313a;
      }
      .gls-badge {
        width: 7px;
        height: 7px;
        border-radius: 50%;
        background: #00b8a3;
      }
    `;
    const btn = document.createElement('button');
    btn.className = 'gls-manual-btn';
    btn.innerHTML = `<span class="gls-badge"></span><span>Sync Submission to GitHub</span>`;
    btn.onclick = () => {
      const current = parseSubmissionContextFromUrl();
      if (!current) return;
      triggerBackgroundSync({
        submissionId: current.submissionId,
        titleSlug: current.titleSlug,
        source: 'manual',
      });
    };
    shadow.appendChild(style);
    shadow.appendChild(btn);
    document.body.appendChild(manualButtonHost);
  }

  manualButtonHost.style.display = 'block';
}

function checkDomAcceptedFallback() {
  if (Date.now() - lastSubmitIntentAt > 90_000) return;
  const ctx = parseSubmissionContextFromUrl();
  if (!ctx || triggeredSubmissionIds.has(ctx.submissionId)) return;

  const resultBadge = document.querySelector('[data-e2e-locator="submission-result"]');
  const resultText = (resultBadge?.textContent ?? '').trim().toLowerCase();
  if (resultText === 'accepted' || resultText.startsWith('accepted')) {
    triggerCheckIfAccepted(ctx.submissionId, ctx.titleSlug);
  }
}

const observer = new MutationObserver(() => {
  updateManualSyncButton();
  checkDomAcceptedFallback();
});
if (document.body) {
  observer.observe(document.body, { childList: true, subtree: true });
  updateManualSyncButton();
}

// Optional Cloudflare/tab-context fetch bridge & background toast notifications
chrome.runtime.onMessage.addListener(
  (message: PageProxyFetchRequest | ShowSyncToastMessage, _sender, sendResponse) => {
    if (message?.type === 'SHOW_SYNC_TOAST') {
      toast.show({
        variant: message.variant,
        title: message.title,
        subtitle: message.subtitle,
        linkUrl: message.linkUrl,
        linkLabel: message.linkLabel,
        autoHideMs: message.variant === 'success' ? 5000 : undefined,
      });
      return;
    }

    if (message?.type !== 'PROXY_LEETCODE_FETCH') return;

  const headers: Record<string, string> = { ...(message.headers ?? {}) };
  delete headers.Referer;
  if (!headers['x-csrftoken']) {
    const csrfMatch = document.cookie.match(/(?:^|;\s*)csrftoken=([^;]+)/);
    if (csrfMatch?.[1]) {
      headers['x-csrftoken'] = decodeURIComponent(csrfMatch[1]);
    }
  }

  fetch(message.url, {
    method: message.method,
    headers,
    body: message.body,
    credentials: 'include',
    cache: 'no-store',
  })
    .then(async (res) => {
      const text = await res.text();
      sendResponse({
        ok: true,
        status: res.status,
        text,
        retryAfter: res.headers.get('retry-after'),
      });
    })
    .catch((err) => {
      sendResponse({
        ok: false,
        error: err instanceof Error ? err.message : 'Tab proxy fetch failed',
      });
    });

  return true;
});
