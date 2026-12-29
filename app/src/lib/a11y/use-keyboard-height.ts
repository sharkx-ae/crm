import { useEffect, useState } from 'react';
import { Keyboard, Platform } from 'react-native';

/**
 * The height of the on-screen keyboard (0 when hidden), from the keyboard's own events.
 * Android is edge-to-edge (mandatory since Android 15): the window no longer resizes when the keyboard opens, so
 * KeyboardAvoidingView does nothing there and the keyboard would sit on top of the field and the primary button.
 * Screens add this much padding at the bottom instead; it behaves the same on iOS.
 */
export function useKeyboardHeight(): number {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    const show = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hide = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const a = Keyboard.addListener(show, (e) => setHeight(e.endCoordinates.height));
    const b = Keyboard.addListener(hide, () => setHeight(0));
    return () => {
      a.remove();
      b.remove();
    };
  }, []);
  return height;
}
