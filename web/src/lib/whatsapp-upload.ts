import { WA_MAX_FILE_BYTES, waSendResponse } from '../contracts/whatsapp.ts';

// R15: the browser side of sending a file. Quick checks so a wrong file is refused before it is uploaded (the api decides
// again from the bytes, and is the one that counts), and the upload itself: raw bytes to the BFF route, not a Server Action.

/** What the picker offers. Only a hint for the person: the api trusts the bytes, never the name. */
export const FILE_ACCEPT = '.jpg,.jpeg,.png,.mp4,.3gp,.pdf,.txt,.doc,.docx,.xls,.xlsx,.ppt,.pptx';
export const PHOTO_MAX_BYTES = 5 * 1024 * 1024;
const PHOTO_EXT = new Set(['jpg', 'jpeg', 'png']);
const OTHER_EXT = new Set([
  'mp4',
  '3gp',
  'pdf',
  'txt',
  'doc',
  'docx',
  'xls',
  'xlsx',
  'ppt',
  'pptx',
]);

export type FileProblem = 'too_large' | 'type_not_allowed' | 'empty';

export function checkFile(file: { name: string; size: number }): FileProblem | null {
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  if (!PHOTO_EXT.has(ext) && !OTHER_EXT.has(ext)) return 'type_not_allowed';
  if (file.size === 0) return 'empty';
  if (file.size > (PHOTO_EXT.has(ext) ? PHOTO_MAX_BYTES : WA_MAX_FILE_BYTES)) return 'too_large';
  return null;
}

/** `duplicate`: the api already had a message with this request id, and kept that one (R20 S2). */
export type UploadResult =
  | { ok: true; duplicate: boolean }
  | { ok: false; reason: string | null; status: number };

export async function uploadWhatsAppFile(o: {
  projectId: string;
  conversationId: string;
  file: File;
  caption: string;
  clientRequestId: string;
}): Promise<UploadResult> {
  const q = new URLSearchParams({ clientRequestId: o.clientRequestId, fileName: o.file.name });
  if (o.caption.trim()) q.set('caption', o.caption.trim());
  let res: Response;
  try {
    res = await fetch(`/api/projects/${o.projectId}/conversations/${o.conversationId}/media?${q}`, {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream' },
      body: o.file,
      credentials: 'same-origin',
    });
  } catch {
    return { ok: false, reason: null, status: 0 };
  }
  const json: unknown = await res.json().catch(() => undefined);
  const sent = res.ok ? waSendResponse.safeParse(json) : null;
  if (sent?.success) return { ok: true, duplicate: sent.data.duplicate };
  const details = (json as { error?: { details?: { reason?: unknown } } } | undefined)?.error
    ?.details;
  return {
    ok: false,
    reason: typeof details?.reason === 'string' ? details.reason : null,
    status: res.status,
  };
}
