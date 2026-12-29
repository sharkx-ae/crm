import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { connectorView, disconnectProjectName, openConnection } from './open-connection.ts';

const row = { projectId: 'new-client', platform: 'meta' };

describe('openConnection', () => {
  it('opens the connector with the project id only after the project is the chosen one', async () => {
    const order: string[] = [];
    await openConnection(row, {
      open: async () => {
        order.push('open');
        return true;
      },
      isCurrent: () => true,
      push: (p) => order.push(`push ${p.projectId}/${p.platform}`),
      failed: () => order.push('failed'),
    });
    expect(order).toEqual(['open', 'push new-client/meta']);
  });

  it('opens nothing and says so when the project cannot be opened', async () => {
    const push = vi.fn();
    const failed = vi.fn();
    await openConnection(row, { open: async () => false, isCurrent: () => true, push, failed });
    expect(push).not.toHaveBeenCalled();
    expect(failed).toHaveBeenCalledTimes(1);
  });

  it('after two quick taps, only the latest one opens', async () => {
    let latest = 0;
    const pushed: string[] = [];
    const slow = (id: string, mine: number) =>
      openConnection(
        { projectId: id, platform: 'meta' },
        {
          open: async (_id, isCurrent) => {
            await Promise.resolve();
            return isCurrent();
          },
          isCurrent: () => mine === latest,
          push: (p) => pushed.push(p.projectId),
          failed: () => pushed.push('failed'),
        },
      );
    latest = 1;
    const first = slow('first', 1);
    latest = 2;
    const second = slow('second', 2);
    await Promise.all([first, second]);
    expect(pushed).toEqual(['second']); // the first tap is silent: no screen, no message
  });

  it('opens nothing, and says nothing, when the person left Connections meanwhile', async () => {
    let onScreen = true;
    const push = vi.fn();
    const failed = vi.fn();
    await openConnection(row, {
      open: async () => {
        onScreen = false;
        return true;
      },
      isCurrent: () => onScreen,
      push,
      failed,
    });
    expect(push).not.toHaveBeenCalled();
    expect(failed).not.toHaveBeenCalled();
  });
});

describe('connectorView', () => {
  it('shows the connector only for the client project it was opened for', () => {
    expect(connectorView({ status: 'ready', project: { id: 'a' } }, 'a')).toBe('show');
    expect(connectorView({ status: 'ready', project: { id: 'a' } }, undefined)).toBe('show');
  });

  it('says it is another client project, with a way back, and not that there is none', () => {
    expect(connectorView({ status: 'ready', project: { id: 'a' } }, 'b')).toBe('wrongProject');
  });

  it('keeps "no client project" for the case where there really is none', () => {
    expect(connectorView({ status: 'ready', project: null }, 'b')).toBe('noProject');
    expect(connectorView({ status: 'loading' }, 'b')).toBe('loading');
    expect(connectorView({ status: 'error' }, 'b')).toBe('error');
  });
});

describe('disconnectProjectName', () => {
  it('names the client project by id, and is null for one that is not in the list', () => {
    const options = [{ id: 'a', name: 'Skyline' }];
    expect(disconnectProjectName(options, 'a')).toBe('Skyline');
    expect(disconnectProjectName(options, 'zzz')).toBeNull();
    expect(disconnectProjectName(options, undefined)).toBeNull();
  });
});

// The components cannot be rendered in this project's tests (logic only, D11). These check the wiring instead: each
// screen must hand its decision to the functions above, so putting back the old screen fails here.
describe('the screens use the decisions above (M23-17, M23-36)', () => {
  const src = (f: string) => readFileSync(`src/app/${f}`, 'utf8');

  it('the project list drops a late answer when the session changed (open() of the provider)', () => {
    const s = readFileSync('src/lib/session/project-context.tsx', 'utf8');
    expect(s).toContain('sessionEpoch');
    expect(s).toMatch(/epoch === sessionEpoch\.current/);
    expect(s).toMatch(/openProject\(\s*optionsRef\.current,[\s\S]*?current,\s*\)/);
  });

  it('Connections opens a row through openConnection, with the latest-tap gate, and never selects a project itself', () => {
    const s = src('connections.tsx');
    expect(s).toContain('openConnection(');
    expect(s).toContain('latestGate');
    expect(s).toContain('useFocusEffect');
    expect(s).not.toMatch(/project\.select\(/);
    expect(s).not.toMatch(/params: \{ platform \}/); // the connector always gets the project's id
  });

  it('the connector screen decides what to show with connectorView and has the wrong-project message', () => {
    const s = src('integrations/[platform].tsx');
    expect(s).toContain('connectorView(');
    expect(s).toContain('integrations.wrongProject.title');
  });

  it('the Disconnect sheet names the client project and keeps Disconnect off without it', () => {
    const s = src('integration-disconnect.tsx');
    expect(s).toContain('disconnectProjectName(');
    expect(s).toContain('integrations.disconnect.forProject');
    expect(s).toMatch(/disabled=\{offline \|\| busy \|\| !projectName \|\| !number\.ready\}/);
  });
});

describe('a client project that cannot be opened is an error, not a success (M23-42)', () => {
  it('Connections tells it as an error toast, with the alert icon, not the check', () => {
    expect(readFileSync('src/app/connections.tsx', 'utf8')).toMatch(
      /toast\(t\('integrations\.connections\.openFailed'\), 'error'\)/,
    );
  });
});

describe('a row of Connections is headed by the client project (M23-32)', () => {
  it('names the client project first and the connector in the line under it, as the mockup does', () => {
    const s = readFileSync('src/app/connections.tsx', 'utf8');
    expect(s).toMatch(/name=\{row\.projectName\}/);
    expect(s).toMatch(/line=\{\[t\(`integrations\.platform\.\$\{row\.platform\}`\)/);
  });
});
