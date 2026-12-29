/**
 * The one switch for push notifications in the phone app (M4). OFF for now: with `false` the app never loads
 * expo-notifications, never asks for permission, never registers this phone, never listens for a tapped notification,
 * and the Notifications screen is not reachable (More has no button for it). Nothing else in the app depends on it.
 *
 * To bring push back: set this to `true`, then follow the M4 portal list (EAS project id, APNs and FCM credentials, a
 * build that carries them). The code is all still here: lib/push, components/push, app/notifications.tsx and the
 * `registerDevice`, `removeDevice` and notification-prefs calls in lib/api/endpoints.ts.
 */
export const PUSH_ENABLED = false;
