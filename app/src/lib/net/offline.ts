/**
 * From expo-network's state: offline only when the phone says it has no connection at all. `isInternetReachable` is
 * deliberately ignored: on a hotspot, a VPN or a captive network Android reports it false while the app's own server
 * is perfectly reachable, and a wrong "offline" must never block a person (found on the first phone test).
 */
export function isOffline(state: {
  isConnected?: boolean;
  isInternetReachable?: boolean;
}): boolean {
  return state.isConnected === false;
}
