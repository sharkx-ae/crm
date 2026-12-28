import { useEffect, useRef, useState } from 'react';
import { ApiError, isStale } from '../../lib/api/error.ts';
import { errorMessage } from '../../lib/api/error-message.ts';
import { alertGone } from '../../lib/nav/alert-gone.ts';
import { useStillOpen } from '../../lib/nav/use-still-open.ts';
import { saveFailure } from '../../lib/settings/save-failure.ts';
import { useToast } from '../ui/toast.tsx';

/**
 * One save of a settings form: one request however often the button is tapped, never repeated by itself. A failure is
 * said on the screen and what was typed stays; a client project that is gone (404) sends the person back.
 */
export function useSettingSave(title: string, dirty: boolean, onMissing: () => void) {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const running = useRef(false);
  const stillOpen = useStillOpen();
  // Discarded: the message is about a change that is gone, and must not come back with the next one.
  useEffect(() => {
    if (!dirty) setNotice(null);
  }, [dirty]);
  const toast = useToast();

  const save = async (send: () => Promise<void>) => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setNotice(null);
    try {
      await send();
    } catch (e) {
      const what = saveFailure(
        isStale(e),
        e instanceof ApiError ? e.status : undefined,
        stillOpen(),
      );
      if (what === 'nothing') return;
      const message = errorMessage(e);
      if (what === 'alert') alertGone(title)(message);
      else if (what === 'back') {
        toast(message, 'error');
        onMissing();
      } else setNotice(message);
    } finally {
      running.current = false;
      if (stillOpen()) setBusy(false);
    }
  };
  return { busy, notice, save };
}
