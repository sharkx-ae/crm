import { Skeleton } from '../ui/skeleton.tsx';

/** What the right pane shows while a chat opens: a header and a few bubbles, so the pane is never an empty dark block. */
export function ThreadBubbleSkeleton() {
  return (
    <div className="flex min-h-0 flex-1 flex-col justify-end gap-3 overflow-hidden px-4 py-4">
      <Skeleton className="h-12 w-[55%] rounded-card" />
      <Skeleton className="ms-auto h-16 w-[45%] rounded-card" />
      <Skeleton className="h-10 w-[38%] rounded-card" />
      <Skeleton className="ms-auto h-12 w-[50%] rounded-card" />
      <Skeleton className="h-14 w-[60%] rounded-card" />
    </div>
  );
}

export function ThreadSkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-busy="true" className="flex min-h-0 flex-1 flex-col">
      <span className="sr-only">{label}</span>
      <div className="flex flex-none items-center gap-3 border-role-line border-b px-3 py-2.5">
        <Skeleton className="size-10 rounded-full" />
        <div className="flex flex-1 flex-col gap-2">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-3 w-56" />
        </div>
      </div>
      <ThreadBubbleSkeleton />
    </div>
  );
}
