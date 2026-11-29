import type { z } from 'zod';
import { getInboxChats, getInboxSummary, getInboxThread } from '../data/inbox.ts';
import {
  type InboxMoreBody,
  type InboxPollBody,
  type InboxPollResponse,
  inboxMoreBody,
  inboxPollBody,
  inboxPollResponse,
} from './poll-schema.ts';

function issuesOf(error: z.ZodError): { path: string; code: string }[] {
  return error.issues.map((issue) => ({ path: issue.path.join('.'), code: issue.code }));
}

export function parsePoll(
  raw: unknown,
): InboxPollBody | { issues: { path: string; code: string }[] } {
  const parsed = inboxPollBody.safeParse(raw);
  return parsed.success ? parsed.data : { issues: issuesOf(parsed.error) };
}

export function parseMore(
  raw: unknown,
): InboxMoreBody | { issues: { path: string; code: string }[] } {
  const parsed = inboxMoreBody.safeParse(raw);
  return parsed.success ? parsed.data : { issues: issuesOf(parsed.error) };
}

export function isIssues(
  value: InboxPollBody | InboxMoreBody | { issues: { path: string; code: string }[] },
): value is { issues: { path: string; code: string }[] } {
  return 'issues' in value;
}

export async function runPoll(projectId: string, body: InboxPollBody): Promise<InboxPollResponse> {
  const parts = new Set(body.parts);
  const list = { tab: body.tab, numberId: body.numberId, q: body.q };
  const [summary, chats, thread] = await Promise.all([
    parts.has('summary') ? getInboxSummary(projectId) : undefined,
    parts.has('chats') ? getInboxChats(projectId, list) : undefined,
    parts.has('thread') && body.conversationId
      ? getInboxThread(projectId, body.conversationId)
      : undefined,
  ]);
  return inboxPollResponse.parse({
    servedAt: summary?.servedAt ?? new Date().toISOString(),
    ...(summary ? { summary } : {}),
    ...(chats ? { chats } : {}),
    ...(thread ? { thread } : {}),
    ...(parts.has('thread') && body.conversationId && thread === null ? { threadGone: true } : {}),
  });
}

export async function runMore(projectId: string, body: InboxMoreBody): Promise<InboxPollResponse> {
  const list = { tab: body.tab, numberId: body.numberId, q: body.q, cursor: body.cursor };
  if (body.kind === 'chats') {
    const chats = await getInboxChats(projectId, list);
    return inboxPollResponse.parse({ servedAt: new Date().toISOString(), chats });
  }
  const thread = await getInboxThread(projectId, body.conversationId as string, {
    before: body.cursor,
  });
  return inboxPollResponse.parse({
    servedAt: new Date().toISOString(),
    ...(thread ? { thread } : { threadGone: true }),
  });
}
