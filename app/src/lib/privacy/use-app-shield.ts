import {
  disableAppSwitcherProtectionAsync,
  enableAppSwitcherProtectionAsync,
  allowScreenCaptureAsync,
  preventScreenCaptureAsync,
} from 'expo-screen-capture';
import { useEffect } from 'react';
import { Platform } from 'react-native';
import { shieldPlan } from './shield-plan.ts';

const KEY = 'yan-app-shield';

/** Applies shieldPlan for the life of the app. A failure to protect never stops the app from starting. */
export function useAppShield(): void {
  useEffect(() => {
    const plan = shieldPlan(Platform.OS, __DEV__);
    if (plan === 'ios-blur') void enableAppSwitcherProtectionAsync(1).catch(() => undefined);
    if (plan === 'android-secure') void preventScreenCaptureAsync(KEY).catch(() => undefined);
    return () => {
      if (plan === 'ios-blur') void disableAppSwitcherProtectionAsync().catch(() => undefined);
      if (plan === 'android-secure') void allowScreenCaptureAsync(KEY).catch(() => undefined);
    };
  }, []);
}
