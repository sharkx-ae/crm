'use client';

import errors from '../../messages/en/errors.json';
import ui from '../../messages/en/ui.json';

// Root error boundary when `[locale]/layout.tsx` itself fails. Self-contained (no NextIntlClientProvider).
export default function GlobalError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en" dir="ltr" data-theme="yan-dark">
      <body className="grid min-h-dvh place-items-center bg-[#07081F] p-6 text-[#FFFEFF]">
        <main className="flex w-full max-w-md flex-col gap-4 rounded-[20px] border border-white/10 bg-white/5 p-6">
          <h1 className="text-xl font-semibold">{ui.errorShort.INTERNAL}</h1>
          <p className="text-sm text-[#A3A5CC]">{errors.INTERNAL}</p>
          <div>
            <button
              type="button"
              onClick={reset}
              className="cursor-pointer rounded-[14px] bg-gradient-to-r from-[#5B6CFF] via-[#A07CF8] to-[#F287B7] px-4 py-2 text-sm font-medium text-[#07081F]"
            >
              {ui.tryAgain}
            </button>
          </div>
        </main>
      </body>
    </html>
  );
}
