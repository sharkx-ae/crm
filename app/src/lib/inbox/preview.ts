import type { InboxChat } from '../../contracts/inbox.ts';

// The preview line of a chat row (M10 S3), the same rules as the web's chat row.
type PreviewChat = Pick<InboxChat, 'lastPreview' | 'lastType' | 'lastMessageAt' | 'lastOutboundAt'>;

/** The last message was ours: the last outbound message is the last message. */
export function isLastOutbound(c: Pick<InboxChat, 'lastMessageAt' | 'lastOutboundAt'>): boolean {
  if (!c.lastOutboundAt || !c.lastMessageAt) return false;
  return c.lastOutboundAt === c.lastMessageAt;
}

/**
 * The text of the last message with "You: " in front when it was ours. A message without text shows the name of its
 * kind ("Photo", "Voice message"), with no "You:" (as on the web); `typeLabel` and `you` come from the catalog.
 */
export function previewText(
  c: PreviewChat,
  typeLabel: (type: InboxChat['lastType']) => string,
  you: (preview: string) => string,
): string {
  if (c.lastPreview) return isLastOutbound(c) ? you(c.lastPreview) : c.lastPreview;
  return typeLabel(c.lastType);
}
