(() => {
  const FLAG = '__gitoleetsync_hooked__';
  const win = window as unknown as Record<string, unknown>;
  if (win[FLAG]) return;
  win[FLAG] = true;

  interface PendingSubmission {
    titleSlug: string;
    code?: string;
    lang?: string;
  }

  const pendingById = new Map<number, PendingSubmission>();
  const emittedIds = new Set<number>();
  let lastSubmitAt = 0;

  function emitAccepted(detail: {
    submissionId: number;
    titleSlug: string;
    code?: string;
    lang?: string;
  }) {
    if (!detail.submissionId || emittedIds.has(detail.submissionId)) {
      return;
    }
    emittedIds.add(detail.submissionId);
    window.dispatchEvent(
      new CustomEvent('GITOLEET_SUBMISSION_ACCEPTED', {
        detail,
      })
    );
  }

  function extractSlugFromPath(pathname: string): string {
    const match = pathname.match(/\/problems\/([a-z0-9-]+)\//i);
    return match?.[1] ?? '';
  }

  function toFullUrl(rawUrl: string): string {
    try {
      return rawUrl.startsWith('http')
        ? rawUrl
        : new URL(rawUrl, window.location.origin).href;
    } catch {
      return rawUrl;
    }
  }

  function inspectSubmissionStart(fullUrl: string, reqBodyText: string | null): {
    isSubmit: boolean;
    isCheckId: number | null;
    isGraphql: boolean;
    graphqlSubIdVar: number | null;
    submitMeta: PendingSubmission | null;
  } {
    let pathname = '';
    try {
      pathname = new URL(fullUrl).pathname;
    } catch {
      return {
        isSubmit: false,
        isCheckId: null,
        isGraphql: false,
        graphqlSubIdVar: null,
        submitMeta: null,
      };
    }

    const isSubmit = /\/problems\/[a-z0-9-]+\/submit\/?$/i.test(pathname);
    const checkMatch = /\/submissions\/detail\/(\d+)\/check\/?$/i.exec(pathname);
    const isCheckId = checkMatch ? Number(checkMatch[1]) : null;
    const isGraphql = /\/graphql\/?$/i.test(pathname);

    let submitMeta: PendingSubmission | null = null;
    if (isSubmit) {
      lastSubmitAt = Date.now();
      const slug = extractSlugFromPath(pathname) || extractSlugFromPath(window.location.pathname);
      if (reqBodyText) {
        try {
          const parsed = JSON.parse(reqBodyText) as { typed_code?: string; lang?: string };
          submitMeta = { titleSlug: slug, code: parsed.typed_code, lang: parsed.lang };
        } catch {
          submitMeta = { titleSlug: slug };
        }
      } else {
        submitMeta = { titleSlug: slug };
      }
    }

    let graphqlSubIdVar: number | null = null;
    if (isGraphql && reqBodyText) {
      try {
        const parsed = JSON.parse(reqBodyText) as { variables?: { submissionId?: number | string } };
        const idNum = Number(parsed?.variables?.submissionId);
        if (Number.isFinite(idNum) && idNum > 0) {
          graphqlSubIdVar = idNum;
        }
      } catch {
        // Ignore
      }
    }

    return { isSubmit, isCheckId, isGraphql, graphqlSubIdVar, submitMeta };
  }

  function handleResponseJson(
    ctx: ReturnType<typeof inspectSubmissionStart>,
    data: unknown
  ) {
    if (!data || typeof data !== 'object') return;
    const obj = data as Record<string, unknown>;

    if (ctx.isSubmit && ctx.submitMeta) {
      const subId = Number(obj.submission_id);
      if (Number.isFinite(subId) && subId > 0) {
        pendingById.set(subId, ctx.submitMeta);
        lastSubmitAt = Date.now();
      }
    }

    if (ctx.isCheckId) {
      const state = obj.state;
      const statusMsg = obj.status_msg;
      const statusCode = obj.status_code;
      const isAccepted =
        state === 'SUCCESS' && (statusMsg === 'Accepted' || statusCode === 10);
      if (isAccepted) {
        const pending = pendingById.get(ctx.isCheckId);
        const titleSlug =
          pending?.titleSlug || extractSlugFromPath(window.location.pathname);
        if (titleSlug) {
          emitAccepted({
            submissionId: ctx.isCheckId,
            titleSlug,
            code: pending?.code,
            lang: pending?.lang ?? (typeof obj.lang === 'string' ? obj.lang : undefined),
          });
        }
      }
    }

    if (ctx.isGraphql) {
      const gqlData = obj.data as Record<string, unknown> | undefined;
      const details = gqlData?.submissionDetails as
        | {
            id?: number | string;
            statusCode?: number;
            code?: string;
            lang?: { name?: string };
            question?: { titleSlug?: string };
          }
        | undefined;

      if (details && details.statusCode === 10) {
        const subId = Number(details.id ?? ctx.graphqlSubIdVar);
        const slug =
          details.question?.titleSlug || extractSlugFromPath(window.location.pathname);
        const recentlySubmitted = Date.now() - lastSubmitAt < 60_000;
        if (Number.isFinite(subId) && subId > 0 && slug && (pendingById.has(subId) || recentlySubmitted)) {
          emitAccepted({
            submissionId: subId,
            titleSlug: slug,
            code: details.code,
            lang: details.lang?.name,
          });
        }
      }
    }
  }

  // 1. Intercept window.fetch
  const originalFetch = window.fetch.bind(window);
  window.fetch = async function (...args: Parameters<typeof fetch>): Promise<Response> {
    const [input, init] = args;
    const rawUrl =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.href
          : typeof Request !== 'undefined' && input instanceof Request
            ? input.url
            : String(input);

    const reqBody = typeof init?.body === 'string' ? init.body : null;
    const ctx = inspectSubmissionStart(toFullUrl(rawUrl), reqBody);
    const response = await originalFetch(...args);

    if (response.ok && (ctx.isSubmit || ctx.isCheckId || ctx.isGraphql)) {
      response
        .clone()
        .json()
        .then((json: unknown) => handleResponseJson(ctx, json))
        .catch(() => {});
    }

    return response;
  };

  // 2. Intercept XMLHttpRequest (used by axios / legacy LeetCode components)
  const XhrProto = XMLHttpRequest.prototype;
  const origOpen = XhrProto.open;
  const origSend = XhrProto.send;
  const xhrUrls = new WeakMap<XMLHttpRequest, string>();

  XhrProto.open = function (
    method: string,
    url: string | URL,
    asyncFlag?: boolean,
    username?: string | null,
    password?: string | null
  ) {
    xhrUrls.set(this, typeof url === 'string' ? url : url.href);
    return origOpen.call(this, method, url, asyncFlag ?? true, username ?? null, password ?? null);
  };

  XhrProto.send = function (body?: Document | XMLHttpRequestBodyInit | null) {
    const rawUrl = xhrUrls.get(this) ?? '';
    const reqBody = typeof body === 'string' ? body : null;
    const ctx = inspectSubmissionStart(toFullUrl(rawUrl), reqBody);

    if (ctx.isSubmit || ctx.isCheckId || ctx.isGraphql) {
      this.addEventListener('load', () => {
        if (this.status >= 200 && this.status < 300 && typeof this.responseText === 'string') {
          try {
            handleResponseJson(ctx, JSON.parse(this.responseText));
          } catch {
            // Ignore non-JSON
          }
        }
      });
    }

    return origSend.call(this, body);
  };
})();
