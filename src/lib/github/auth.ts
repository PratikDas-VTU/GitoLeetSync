import { GITHUB_API_BASE_URL } from '../../shared/constants';
import type { DeviceFlowPrompt, GitHubAuthState, GitHubUser, RepoInfo } from '../../shared/types';

export async function requestDeviceCode(
  clientId: string,
  fetchFn: typeof fetch = fetch.bind(globalThis)
): Promise<DeviceFlowPrompt> {
  const trimmed = clientId.trim();
  if (!trimmed) {
    throw new Error('GitHub OAuth Client ID is required for Device Flow.');
  }

  const res = await fetchFn('https://github.com/login/device/code', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      client_id: trimmed,
      scope: 'repo',
    }),
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`GitHub Device Flow error (${res.status}): ${body}`);
  }

  const data = (await res.json()) as {
    device_code?: string;
    user_code?: string;
    verification_uri?: string;
    expires_in?: number;
    interval?: number;
    error?: string;
    error_description?: string;
  };

  if (data.error || !data.device_code || !data.user_code || !data.verification_uri) {
    throw new Error(data.error_description ?? data.error ?? 'Invalid device code response.');
  }

  return {
    deviceCode: data.device_code,
    userCode: data.user_code,
    verificationUri: data.verification_uri,
    expiresAt: Date.now() + (data.expires_in ?? 900) * 1000,
    intervalSeconds: data.interval ?? 5,
  };
}

export type DevicePollResult =
  | { status: 'pending'; nextIntervalSeconds: number }
  | { status: 'authorized'; auth: GitHubAuthState }
  | { status: 'expired' | 'denied'; message: string };

export async function pollDeviceFlowOnce(
  clientId: string,
  deviceCode: string,
  currentIntervalSeconds: number,
  fetchFn: typeof fetch = fetch.bind(globalThis)
): Promise<DevicePollResult> {
  const res = await fetchFn('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      client_id: clientId.trim(),
      device_code: deviceCode,
      grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
    }),
  });

  if (!res.ok) {
    throw new Error(`GitHub token poll failed (${res.status})`);
  }

  const data = (await res.json()) as {
    access_token?: string;
    error?: string;
    error_description?: string;
    interval?: number;
  };

  if (data.access_token) {
    const user = await fetchGitHubUser(data.access_token, fetchFn);
    return {
      status: 'authorized',
      auth: {
        token: data.access_token,
        method: 'device_flow',
        user,
      },
    };
  }

  if (data.error === 'authorization_pending') {
    return { status: 'pending', nextIntervalSeconds: currentIntervalSeconds };
  }
  if (data.error === 'slow_down') {
    return {
      status: 'pending',
      nextIntervalSeconds: data.interval ?? currentIntervalSeconds + 5,
    };
  }
  if (data.error === 'expired_token') {
    return { status: 'expired', message: 'Device code expired. Start authorization again.' };
  }
  return {
    status: 'denied',
    message: data.error_description ?? data.error ?? 'Authorization was denied.',
  };
}

export async function fetchGitHubUser(
  token: string,
  fetchFn: typeof fetch = fetch.bind(globalThis)
): Promise<GitHubUser> {
  const res = await fetchFn(`${GITHUB_API_BASE_URL}/user`, {
    headers: {
      Authorization: `Bearer ${token.trim()}`,
      Accept: 'application/vnd.github+json',
    },
  });

  if (!res.ok) {
    if (res.status === 401) {
      throw new Error('Invalid or expired GitHub token.');
    }
    throw new Error(`GitHub user lookup failed (${res.status})`);
  }

  const data = (await res.json()) as {
    login: string;
    avatar_url: string;
    html_url: string;
  };

  return {
    login: data.login,
    avatarUrl: data.avatar_url,
    htmlUrl: data.html_url,
  };
}

export async function verifyPersonalAccessToken(
  token: string,
  fetchFn: typeof fetch = fetch.bind(globalThis)
): Promise<GitHubAuthState> {
  const cleanToken = token.trim();
  if (!cleanToken) {
    throw new Error('Please paste a GitHub Personal Access Token.');
  }
  const user = await fetchGitHubUser(cleanToken, fetchFn);
  return {
    token: cleanToken,
    method: 'pat',
    user,
  };
}

export async function listUserRepositories(
  token: string,
  fetchFn: typeof fetch = fetch.bind(globalThis)
): Promise<RepoInfo[]> {
  const res = await fetchFn(
    `${GITHUB_API_BASE_URL}/user/repos?sort=updated&per_page=100&affiliation=owner,collaborator`,
    {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
      },
    }
  );

  if (!res.ok) {
    throw new Error(`Failed to fetch repositories (${res.status})`);
  }

  const repos = (await res.json()) as Array<{
    name: string;
    full_name: string;
    default_branch: string;
    private: boolean;
    html_url: string;
    owner: { login: string };
  }>;

  return repos.map((r) => ({
    owner: r.owner.login,
    name: r.name,
    fullName: r.full_name,
    defaultBranch: r.default_branch || 'main',
    private: r.private,
    htmlUrl: r.html_url,
  }));
}

export async function createGitHubRepository(
  token: string,
  params: { name: string; isPrivate: boolean; description?: string },
  fetchFn: typeof fetch = fetch.bind(globalThis)
): Promise<RepoInfo> {
  const res = await fetchFn(`${GITHUB_API_BASE_URL}/user/repos`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      name: params.name.trim(),
      private: params.isPrivate,
      description:
        params.description ?? 'LeetCode solutions synced automatically by GitoLeetSync.',
      auto_init: true,
    }),
  });

  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { message?: string };
    throw new Error(err.message ?? `Failed to create repository (${res.status})`);
  }

  const r = (await res.json()) as {
    name: string;
    full_name: string;
    default_branch: string;
    private: boolean;
    html_url: string;
    owner: { login: string };
  };

  return {
    owner: r.owner.login,
    name: r.name,
    fullName: r.full_name,
    defaultBranch: r.default_branch || 'main',
    private: r.private,
    htmlUrl: r.html_url,
  };
}
