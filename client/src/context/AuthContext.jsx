import { createContext, useCallback, useEffect, useMemo, useState } from 'react';
import { apiRequest } from '../services/api.js';

const TOKEN_STORAGE_KEY = 'krikbuzz.token';

export const AuthContext = createContext(null);

// Holds the logged-in user and token for the whole app.
// The token is kept in localStorage so a page refresh does not log the fan out.
export function AuthProvider({ children }) {
  const [token, setToken] = useState(() => localStorage.getItem(TOKEN_STORAGE_KEY));
  const [user, setUser] = useState(null);
  // True while a token saved from a previous visit is being checked with the server.
  const [isRestoring, setIsRestoring] = useState(() => Boolean(localStorage.getItem(TOKEN_STORAGE_KEY)));

  // On first load, exchange a saved token for the current user (and drop it if it has expired).
  useEffect(() => {
    const savedToken = localStorage.getItem(TOKEN_STORAGE_KEY);
    if (!savedToken) return undefined;

    const controller = new AbortController();
    apiRequest('/api/auth/me', { token: savedToken, signal: controller.signal })
      .then((data) => setUser(data.user))
      .catch((error) => {
        if (error.name === 'AbortError') return;
        if (error.status === 401) {
          localStorage.removeItem(TOKEN_STORAGE_KEY);
          setToken(null);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsRestoring(false);
      });

    return () => controller.abort();
  }, []);

  const saveSession = useCallback((session) => {
    localStorage.setItem(TOKEN_STORAGE_KEY, session.token);
    setToken(session.token);
    setUser(session.user);
  }, []);

  const login = useCallback(
    async (credentials) => {
      saveSession(await apiRequest('/api/auth/login', { method: 'POST', body: credentials }));
    },
    [saveSession],
  );

  const signup = useCallback(
    async (details) => {
      saveSession(await apiRequest('/api/auth/signup', { method: 'POST', body: details }));
    },
    [saveSession],
  );

  const logout = useCallback(() => {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
    setToken(null);
    setUser(null);
  }, []);

  const value = useMemo(
    () => ({ user, token, isRestoring, login, signup, logout }),
    [user, token, isRestoring, login, signup, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
