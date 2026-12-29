import { type Attachment, type AttachmentProblem, attachmentProblem } from './attachment.ts';

/**
 * What a newly picked file does to the message being written: refused with a reason, or taken in place of the one before.
 * The phone's copy that is not used is removed at once: the refused one, or the one that is replaced (M23-14).
 */
export function takePicked(
  picked: Attachment,
  current: Attachment | null,
  remove: (uri: string) => void,
): { problem: AttachmentProblem } | { file: Attachment } {
  const problem = attachmentProblem(picked);
  const unused = problem ? picked : current;
  if (unused && unused.uri !== (problem ? current : picked)?.uri) remove(unused.uri);
  return problem ? { problem } : { file: picked };
}
