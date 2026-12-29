// What a tap on a row in Connections does (M23-17, M23-36), apart from the screen so it can be tested. The row's client
// project must become the chosen one before its connector opens, and only the latest tap may do that: a tap that is no
// longer the latest, or one made after the person left Connections, opens nothing and changes nothing.
export type OpenConnectionDeps = {
  /** Makes the client project the chosen one (asking for the list again when it is new). `isCurrent` drops a late answer. */
  open: (projectId: string, isCurrent: () => boolean) => Promise<boolean>;
  /** True while this tap is the latest one and the person is still on Connections. */
  isCurrent: () => boolean;
  /** Opens the connector, with the client project's id. */
  push: (params: { platform: string; projectId: string }) => void;
  /** The client project could not be opened. */
  failed: () => void;
};

export async function openConnection(
  row: { projectId: string; platform: string },
  deps: OpenConnectionDeps,
): Promise<void> {
  const ok = await deps.open(row.projectId, deps.isCurrent);
  if (!deps.isCurrent()) return; // a newer tap, or the person left: nothing opens, nothing is said
  if (!ok) return deps.failed();
  deps.push({ platform: row.platform, projectId: row.projectId });
}

/** What the connector screen shows for the client project it was opened for. */
export type ConnectorView = 'show' | 'wrongProject' | 'noProject' | 'error' | 'loading';

export function connectorView(
  project:
    | { status: 'loading' }
    | { status: 'error' }
    | { status: 'ready'; project: { id: string } | null },
  wanted: string | undefined,
): ConnectorView {
  if (project.status === 'loading') return 'loading';
  if (project.status === 'error') return 'error';
  if (!project.project) return 'noProject';
  // Another client project is open than the one this was opened for: never its connectors under the wrong name.
  return !wanted || project.project.id === wanted ? 'show' : 'wrongProject';
}

/** The client project a Disconnect sheet is for: its name from the list, or null (then Disconnect stays off). */
export function disconnectProjectName(
  options: readonly { id: string; name: string }[],
  projectId: string | undefined,
): string | null {
  return options.find((o) => o.id === projectId)?.name ?? null;
}
