import { useNetworkState } from 'expo-network';
import { isOffline } from './offline.ts';

export function useOffline(): boolean {
  return isOffline(useNetworkState());
}
