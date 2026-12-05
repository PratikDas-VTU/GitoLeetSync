import { useCallback, useEffect, useState } from 'react';
import type { ExtensionMessage, StateSnapshot } from '../../shared/types';

export async function sendExtensionMessage<T>(message: ExtensionMessage): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    chrome.runtime.sendMessage(message, (response: { ok?: boolean; data?: T; error?: string }) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }
      if (!response || !response.ok) {
        reject(new Error(response?.error ?? 'Extension communication failed.'));
        return;
      }
      resolve(response.data as T);
    });
  });
}

export function useExtensionState() {
  const [snapshot, setSnapshot] = useState<StateSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const next = await sendExtensionMessage<StateSnapshot>({ type: 'GET_STATE_SNAPSHOT' });
      setSnapshot(next);
      setError(null);
      document.documentElement.setAttribute('data-theme', next.settings.theme);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load extension state');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();

    let port: chrome.runtime.Port | null = null;
    try {
      port = chrome.runtime.connect({ name: 'gls-ui' });
      port.onMessage.addListener((msg: { type?: string }) => {
        if (msg?.type === 'STATE_UPDATED') {
          void refresh();
        }
      });
    } catch {
      // Fallback to storage listener below
    }

    const onStorageChange = () => {
      void refresh();
    };
    chrome.storage.onChanged.addListener(onStorageChange);

    return () => {
      chrome.storage.onChanged.removeListener(onStorageChange);
      try {
        port?.disconnect();
      } catch {
        // Ignore disconnect error
      }
    };
  }, [refresh]);

  return { snapshot, loading, error, refresh };
}
