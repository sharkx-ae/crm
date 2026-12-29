import { useWindowDimensions } from 'react-native';
import { type SizeClass, sizeClassOf } from './size-class.ts';

/**
 * The size class of the window the app has right now (M9 S1). The window, not the screen: it changes when a phone
 * rotates, a foldable opens, or a tablet goes split-screen, and every screen that reads it re-lays out without
 * restarting. Built-in dimensions API, no dependency.
 */
export function useSizeClass(): { sizeClass: SizeClass; width: number; height: number } {
  const { width, height } = useWindowDimensions();
  return { sizeClass: sizeClassOf(width), width, height };
}
