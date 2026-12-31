import {
  disableAppSwitcherProtectionAsync,
  enableAppSwitcherProtectionAsync,
} from 'expo-screen-capture';
import { useEffect } from 'react';
import { Platform } from 'react-native';
import { shieldPlan } from './shield-plan.ts';

/** Applies shieldPlan for the life of the app. A failure to protect never stops the app from starting. */
export function useAppShield(): void {
  useEffect(() => {
    if (shieldPlan(Platform.OS, __DEV__) !== 'ios-blur') return;
    void enableAppSwitcherProtectionAsync(1).catch(() => undefined);
    return () => void disableAppSwitcherProtectionAsync().catch(() => undefined);
  }, []);
}
