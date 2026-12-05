import { useEffect, useState } from 'react';
import { Check, Copy, ExternalLink, KeyRound, Loader2, ShieldCheck } from 'lucide-react';
import type { DeviceFlowPrompt, GitHubAuthState } from '../../shared/types';
import type { DevicePollResult } from '../../lib/github/auth';
import { sendExtensionMessage } from '../lib/messaging';

interface AuthCardProps {
  defaultClientId: string;
  onAuthenticated: (auth: GitHubAuthState) => void;
}

export function AuthCard({ defaultClientId, onAuthenticated }: AuthCardProps) {
  const [mode, setMode] = useState<'pat' | 'device'>('pat');
  const [patToken, setPatToken] = useState('');
  const [clientId, setClientId] = useState(defaultClientId);
  const [devicePrompt, setDevicePrompt] = useState<DeviceFlowPrompt | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!devicePrompt) return;
    let cancelled = false;
    let delayMs = devicePrompt.intervalSeconds * 1000;

    const tick = async () => {
      if (cancelled) return;
      if (Date.now() > devicePrompt.expiresAt) {
        setError('Device code expired. Generate a new code.');
        setDevicePrompt(null);
        return;
      }

      try {
        const res = await sendExtensionMessage<DevicePollResult>({
          type: 'POLL_DEVICE_FLOW',
          clientId,
          deviceCode: devicePrompt.deviceCode,
          intervalSeconds: Math.round(delayMs / 1000),
          expiresAt: devicePrompt.expiresAt,
        });

        if (cancelled) return;
        if (res.status === 'authorized') {
          setDevicePrompt(null);
          onAuthenticated(res.auth);
          return;
        }
        if (res.status === 'pending') {
          delayMs = res.nextIntervalSeconds * 1000;
        } else {
          setError(res.message);
          setDevicePrompt(null);
          return;
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Polling failed.');
          setDevicePrompt(null);
        }
        return;
      }

      if (!cancelled) {
        timer = window.setTimeout(tick, delayMs);
      }
    };

    let timer = window.setTimeout(tick, delayMs);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [clientId, devicePrompt, onAuthenticated]);

  async function handlePatConnect(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const auth = await sendExtensionMessage<GitHubAuthState>({
        type: 'VERIFY_PAT',
        token: patToken,
      });
      onAuthenticated(auth);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Token verification failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleStartDeviceFlow(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const prompt = await sendExtensionMessage<DeviceFlowPrompt>({
        type: 'START_DEVICE_FLOW',
        clientId,
      });
      setDevicePrompt(prompt);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start Device Flow.');
    } finally {
      setBusy(false);
    }
  }

  async function copyUserCode() {
    if (!devicePrompt) return;
    await navigator.clipboard.writeText(devicePrompt.userCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  return (
    <div
      className="rounded-xl border p-4"
      style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
    >
      <div className="mb-3 flex items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold">1. Connect GitHub</h2>
          <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
            100% client-side — your token stays in local browser storage.
          </p>
        </div>
      </div>

      <div
        className="mb-3 grid grid-cols-2 rounded-lg p-1 text-xs font-medium"
        style={{ backgroundColor: 'var(--bg-elevated)' }}
      >
        <button
          type="button"
          onClick={() => {
            setMode('pat');
            setError(null);
          }}
          className="flex items-center justify-center gap-1.5 rounded-md py-1.5 transition"
          style={{
            backgroundColor: mode === 'pat' ? 'var(--bg-surface)' : 'transparent',
            color: mode === 'pat' ? 'var(--text-primary)' : 'var(--text-secondary)',
          }}
        >
          <KeyRound className="h-3.5 w-3.5" />
          Personal Token
        </button>
        <button
          type="button"
          onClick={() => {
            setMode('device');
            setError(null);
          }}
          className="flex items-center justify-center gap-1.5 rounded-md py-1.5 transition"
          style={{
            backgroundColor: mode === 'device' ? 'var(--bg-surface)' : 'transparent',
            color: mode === 'device' ? 'var(--text-primary)' : 'var(--text-secondary)',
          }}
        >
          <ShieldCheck className="h-3.5 w-3.5" />
          OAuth Device Flow
        </button>
      </div>

      {mode === 'pat' ? (
        <form onSubmit={handlePatConnect} className="space-y-2.5">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span style={{ color: 'var(--text-secondary)' }}>
              Needs <code className="font-mono-code">repo</code> scope (or Fine-grained Contents R/W)
            </span>
            <a
              href="https://github.com/settings/tokens/new?scopes=repo&description=GitoLeetSync"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap font-medium hover:underline"
              style={{ color: 'var(--accent-blue)' }}
            >
              Create token <ExternalLink className="h-3 w-3" />
            </a>
          </div>
          <input
            type="password"
            value={patToken}
            onChange={(e) => setPatToken(e.target.value)}
            placeholder="ghp_... or github_pat_..."
            className="font-mono-code w-full rounded-lg border px-3 py-2 text-xs outline-none focus:ring-1"
            style={{
              backgroundColor: 'var(--bg-canvas)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-primary)',
            }}
          />
          <button
            type="submit"
            disabled={busy || !patToken.trim()}
            className="flex w-full items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold text-white transition disabled:opacity-50"
            style={{ backgroundColor: 'var(--accent-green)' }}
          >
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
            Verify & Connect GitHub
          </button>
        </form>
      ) : (
        <div className="space-y-2.5">
          {!devicePrompt ? (
            <form onSubmit={handleStartDeviceFlow} className="space-y-2.5">
              <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                Enter the Client ID of a GitHub OAuth App with <strong>Device Flow</strong> enabled (no{' '}
                <code className="font-mono-code">client_secret</code> or server required).
              </p>
              <input
                type="text"
                value={clientId}
                onChange={(e) => setClientId(e.target.value)}
                placeholder="Ov23li..."
                className="font-mono-code w-full rounded-lg border px-3 py-2 text-xs outline-none"
                style={{
                  backgroundColor: 'var(--bg-canvas)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              />
              <button
                type="submit"
                disabled={busy || !clientId.trim()}
                className="flex w-full items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold text-white transition disabled:opacity-50"
                style={{ backgroundColor: 'var(--accent-green)' }}
              >
                {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                Generate Device Code
              </button>
            </form>
          ) : (
            <div
              className="space-y-2.5 rounded-lg border p-3 text-center"
              style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
            >
              <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                Copy this code and authorize on GitHub:
              </p>
              <div className="flex items-center justify-center gap-2">
                <span className="font-mono-code text-lg font-bold tracking-widest">
                  {devicePrompt.userCode}
                </span>
                <button
                  type="button"
                  onClick={() => void copyUserCode()}
                  className="rounded-md border p-1.5"
                  style={{ borderColor: 'var(--border-subtle)' }}
                  title="Copy code"
                >
                  {copied ? (
                    <Check className="h-3.5 w-3.5" style={{ color: 'var(--accent-emerald)' }} />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>
              <div className="flex items-center justify-center gap-2">
                <a
                  href={devicePrompt.verificationUri}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-white"
                  style={{ backgroundColor: 'var(--accent-blue)' }}
                >
                  Open GitHub Verification <ExternalLink className="h-3 w-3" />
                </a>
                <button
                  type="button"
                  onClick={() => setDevicePrompt(null)}
                  className="rounded-lg border px-2.5 py-1.5 text-xs"
                  style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
                >
                  Cancel
                </button>
              </div>
              <p className="flex items-center justify-center gap-1.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                <Loader2 className="h-3 w-3 animate-spin" /> Waiting for authorization...
              </p>
            </div>
          )}
        </div>
      )}

      {error ? (
        <p className="mt-2.5 rounded-md px-2.5 py-1.5 text-xs" style={{ backgroundColor: 'rgba(239,71,67,0.12)', color: 'var(--accent-rose)' }}>
          {error}
        </p>
      ) : null}
    </div>
  );
}
