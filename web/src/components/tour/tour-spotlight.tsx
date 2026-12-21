'use client';

// Dims the page and rings the target. The four bars are the scrim (a role colour, both themes). The ring is the
// focus role, 3px, with 8px of air and a 14px corner. A clear plate over the target keeps the step read-only.
export function TourSpotlight({
  box,
  ring,
}: {
  box: { top: number; start: number; width: number; height: number };
  /** Phone steps that point at the hidden rail dock the card and draw no ring. */
  ring: boolean;
}) {
  const bottom = box.top + box.height;
  return (
    <div className="pointer-events-none fixed inset-0 z-[120]" data-tour-layer>
      <div
        className="pointer-events-auto absolute start-0 end-0 top-0 bg-role-scrim"
        style={{ height: box.top }}
      />
      <div
        className="pointer-events-auto absolute start-0 end-0 bg-role-scrim"
        style={{ top: bottom, bottom: 0 }}
      />
      <div
        className="pointer-events-auto absolute bg-role-scrim"
        style={{ top: box.top, height: box.height, insetInlineStart: 0, width: box.start }}
      />
      <div
        className="pointer-events-auto absolute bg-role-scrim"
        style={{
          top: box.top,
          height: box.height,
          insetInlineStart: box.start + box.width,
          insetInlineEnd: 0,
        }}
      />
      <div
        className={
          ring
            ? 'pointer-events-auto absolute rounded-field outline-3 outline-role-focus'
            : 'pointer-events-auto absolute'
        }
        style={{
          top: box.top,
          height: box.height,
          width: box.width,
          insetInlineStart: box.start,
        }}
      />
    </div>
  );
}
