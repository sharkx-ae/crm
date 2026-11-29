// Turns a legal document of messages/en/legal.json into what the page draws. Each section is an object whose keys keep
// their order: `h` is the heading, `p*` a paragraph, `l*` a list item (consecutive ones form one list). Keeping the
// text in the catalog means it is translated like every other string, and the page holds no copy.
export type LegalBlock = { kind: 'p'; text: string } | { kind: 'ul'; items: string[] };
export type LegalSection = { id: string; heading: string; blocks: LegalBlock[] };
export type LegalDoc = 'privacy' | 'terms';

type Translate = {
  (key: string, values?: Record<string, string>): string;
  raw(key: string): unknown;
};

export function legalSections(t: Translate, doc: LegalDoc, email: string): LegalSection[] {
  const sections = t.raw(`${doc}.sections`) as Record<string, Record<string, string>>;
  return Object.entries(sections).map(([id, body]) => {
    const blocks: LegalBlock[] = [];
    for (const key of Object.keys(body)) {
      if (key === 'h') continue;
      const text = t(`${doc}.sections.${id}.${key}`, { email });
      const last = blocks.at(-1);
      if (key.startsWith('l')) {
        if (last?.kind === 'ul') last.items.push(text);
        else blocks.push({ kind: 'ul', items: [text] });
      } else {
        blocks.push({ kind: 'p', text });
      }
    }
    return { id, heading: t(`${doc}.sections.${id}.h`), blocks };
  });
}
