import type { FormSnippetResponse } from '../../contracts/forms.ts';

// The new form key goes straight from its sheet to the form screen behind it (M23-35): starting the form again to read it
// would write one more line in the audit log. It is passed on and not kept: no key stays in memory here.
type Listener = (projectId: string, snippet: FormSnippetResponse) => void;
const listeners = new Set<Listener>();

export const newFormKey = {
  tell(projectId: string, snippet: FormSnippetResponse): void {
    for (const l of listeners) l(projectId, snippet);
  },
  subscribe(l: Listener): () => void {
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  },
};
