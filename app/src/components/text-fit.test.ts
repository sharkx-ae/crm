import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Text must stay inside its box at 390 wide and at 200% text size (M23-34). The browser build showed four places where it
// did not; a test cannot draw them, so it reads the rules that keep them in: a shrinkable row, a maximum width, wrapping
// instead of one line, and a limit on how large a header title may grow.
const read = (f: string) => readFileSync(`src/components/${f}`, 'utf8');

describe('text that must stay in its box (M23-34)', () => {
  it('the time under a chat bubble wraps inside the bubble', () => {
    const s = read('inbox/message-bubble.tsx');
    expect(s).toMatch(/time: \{[^}]*flexShrink: 1/);
    expect(s).toMatch(/timeText: \{[^}]*flexShrink: 1/);
    expect(s).toMatch(/ time: \{[^}]*maxWidth: '100%'/);
  });

  it('a chip, and so the client project chip, is never wider than its row', () => {
    expect(read('ui/chip.tsx')).toMatch(/chip: \{[^}]*maxWidth: '100%'/);
  });

  it('the health pill stays inside its card and wraps its words', () => {
    const s = read('integrations/health-pill.tsx');
    expect(s).toMatch(/pill: \{[^}]*maxWidth: '100%'/);
    expect(s).not.toContain('numberOfLines={1}');
  });

  it('the chat title in the header cannot grow past its row', () => {
    const s = read('inbox/chat-title.tsx');
    expect(s.match(/maxFontSizeMultiplier=/g)?.length).toBe(3);
  });
});
