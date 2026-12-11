import type { LegalSection } from '../../lib/legal.ts';

// A policy page body: title, date and one-sentence lead on a card, a contents list, then the numbered sections.
// From 900px the contents sit beside the text and stay in view. Purely presentational: the page passes the text in.
export function LegalDocument({
  title,
  updated,
  lead,
  tocLabel,
  sections,
}: {
  title: string;
  updated: string;
  lead: string;
  tocLabel: string;
  sections: LegalSection[];
}) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-6 rail:grid-cols-[16rem_minmax(0,1fr)] rail:gap-8">
      <nav
        aria-label={tocLabel}
        className="rounded-card border border-role-line bg-role-panel p-4 shadow-sx rail:sticky rail:top-6"
      >
        <p className="mb-2 font-heading text-label text-role-ink">{tocLabel}</p>
        <ol className="m-0 flex list-none flex-col gap-1 p-0 text-label">
          {sections.map((s, i) => (
            <li key={s.id}>
              <a
                href={`#${s.id}`}
                className="flex gap-2 rounded-btn py-1 text-role-ink-muted hover:text-role-ink"
              >
                <span className="w-5 shrink-0 tabular-nums">{i + 1}.</span>
                <span>{s.heading}</span>
              </a>
            </li>
          ))}
        </ol>
      </nav>

      <article className="min-w-0 rounded-card border border-role-line bg-role-panel p-6 shadow-sx rail:p-10">
        <h1 className="font-display text-hero leading-[1.1] text-role-ink">{title}</h1>
        <p className="mt-2 text-label text-role-ink-muted">{updated}</p>
        <p className="mt-5 max-w-[68ch] text-section">{lead}</p>

        {sections.map((s, i) => (
          <section
            key={s.id}
            id={s.id}
            aria-labelledby={`${s.id}-h`}
            className="mt-10 scroll-mt-6 border-role-line border-t pt-6"
          >
            <h2 id={`${s.id}-h`} className="font-heading text-figure text-role-ink">
              <span className="me-2 tabular-nums text-role-accent">{i + 1}.</span>
              {s.heading}
            </h2>
            <div className="mt-3 flex max-w-[68ch] flex-col gap-3 text-body [overflow-wrap:anywhere]">
              {s.blocks.map((b, bi) =>
                b.kind === 'p' ? (
                  // biome-ignore lint/suspicious/noArrayIndexKey: static document blocks, never reordered
                  <p key={bi}>{b.text}</p>
                ) : (
                  // biome-ignore lint/suspicious/noArrayIndexKey: static document blocks, never reordered
                  <ul key={bi} className="m-0 flex list-disc flex-col gap-2 ps-6">
                    {b.items.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                ),
              )}
            </div>
          </section>
        ))}
      </article>
    </div>
  );
}
