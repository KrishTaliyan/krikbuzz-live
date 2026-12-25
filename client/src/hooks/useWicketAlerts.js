import { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../services/api.js';
import { useAuth } from './useAuth.js';

// The browser subscribes with the server's public key, which arrives as base64url text.
function base64UrlToBytes(text) {
  const base64 = (text + '='.repeat((4 - (text.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
}

const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent);
const isInstalled = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

// The service worker is registered when the page has loaded (production builds only). Gives up
// after a few seconds, e.g. in development where there is none.
function serviceWorkerReady() {
  if (!('serviceWorker' in navigator)) return Promise.resolve(null);
  return Promise.race([navigator.serviceWorker.ready, new Promise((resolve) => setTimeout(() => resolve(null), 5000))]);
}

// Wicket alerts for one match: Web Push through the service worker. Every rule (login, how often a
// device is alerted) is enforced by the server.
//   state: 'checking' | 'unsupported' | 'ios-install' (iPhone: add to Home Screen first)
//          | 'unavailable' (switched off on the server) | 'blocked' (notifications denied) | 'off' | 'on'
export function useWicketAlerts(matchId) {
  const { token } = useAuth();
  const [state, setState] = useState('checking');
  const [settings, setSettings] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!('PushManager' in window) || !('Notification' in window)) {
        setState(isIos() && !isInstalled() ? 'ios-install' : 'unsupported');
        return;
      }
      const registration = await serviceWorkerReady();
      if (cancelled) return;
      if (!registration) return setState('unsupported');
      let data;
      try {
        data = await apiRequest(`/api/matches/${matchId}/alerts`);
      } catch {
        if (!cancelled) setState('unavailable');
        return;
      }
      if (cancelled) return;
      setSettings(data);
      if (!data.enabled) return setState('unavailable');
      if (Notification.permission === 'denied') return setState('blocked');
      const existing = await registration.pushManager.getSubscription();
      if (cancelled) return;
      setState(existing ? 'on' : 'off');
      // Renewed on every visit: the server deletes subscriptions not renewed for 30 days.
      if (existing && token) {
        apiRequest(`/api/matches/${matchId}/alerts`, { method: 'POST', token, body: { subscription: existing.toJSON() } }).catch(() => {});
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [matchId, token]);

  const turnOn = useCallback(async () => {
    if (!token || !settings?.publicKey) return;
    setBusy(true);
    setError(null);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        setState(permission === 'denied' ? 'blocked' : 'off');
        return;
      }
      const registration = await navigator.serviceWorker.ready;
      const subscription =
        (await registration.pushManager.getSubscription()) ??
        (await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: base64UrlToBytes(settings.publicKey) }));
      await apiRequest(`/api/matches/${matchId}/alerts`, { method: 'POST', token, body: { subscription: subscription.toJSON() } });
      setState('on');
    } catch (failure) {
      setError(failure.message || 'Could not turn on wicket alerts. Try again.');
    } finally {
      setBusy(false);
    }
  }, [matchId, settings, token]);

  const turnOff = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.getSubscription();
      if (subscription) {
        // If the server cannot be told now, the push service reports the subscription gone on the
        // next wicket and the server deletes it then.
        if (token) await apiRequest(`/api/matches/${matchId}/alerts`, { method: 'DELETE', token, body: { endpoint: subscription.endpoint } }).catch(() => {});
        await subscription.unsubscribe();
      }
      setState('off');
    } catch (failure) {
      setError(failure.message || 'Could not turn off wicket alerts. Try again.');
    } finally {
      setBusy(false);
    }
  }, [matchId, token]);

  return { state, minGapMinutes: settings?.minGapMinutes ?? 10, busy, error, turnOn, turnOff };
}
