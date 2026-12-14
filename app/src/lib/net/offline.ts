/** From expo-network's state: offline only when the phone says so (unknown is not offline). */
export function isOffline(state: {
  isConnected?: boolean;
  isInternetReachable?: boolean;
}): boolean {
  return state.isConnected === false || state.isInternetReachable === false;
}
