import { environment } from '../../environments/environment';

/** Unlink this device's order alerts from the account that is logging out. */
export function forgetPushDevice(token: string | null) {
  if (!token || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  void navigator.serviceWorker
    .getRegistration()
    .then(async (registration) => {
      const subscription = await registration?.pushManager?.getSubscription();
      if (!subscription) return;
      await fetch(`${environment.apiUrl}/api/push/unsubscribe`, {
        method: 'POST',
        keepalive: true,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ endpoint: subscription.endpoint }),
      });
    })
    .catch(() => undefined);
}
