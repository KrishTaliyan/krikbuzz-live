import { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../services/api.js';

// Calls GET /api/health and reports 'checking' | 'online' | 'offline'.
export function useServerHealth() {
  const [status, setStatus] = useState('checking');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();

    apiRequest('/api/health', { signal: controller.signal })
      .then((data) => setStatus(data?.status === 'ok' ? 'online' : 'offline'))
      .catch((error) => {
        if (error.name !== 'AbortError') setStatus('offline');
      });

    // Cancel the request if the component unmounts before it finishes.
    return () => controller.abort();
  }, [attempt]);

  const retry = useCallback(() => {
    setStatus('checking');
    setAttempt((count) => count + 1);
  }, []);

  return { status, retry };
}
