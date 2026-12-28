import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { toastLook } from './toast-kind.ts';

describe('toastLook (M23-06)', () => {
  it('gives a success the check and the dot, and an error the alert icon and no dot', () => {
    expect(toastLook('success')).toEqual({ icon: 'check', dot: true });
    expect(toastLook('error')).toEqual({ icon: 'alert', dot: false });
  });
});

describe('where an error is told with a toast', () => {
  it('Tasks tells a task that could not be finished as an error, not as a success', () => {
    const src = readFileSync('src/app/(tabs)/tasks.tsx', 'utf8');
    expect(src).toMatch(/toast\(message, 'error'\)/);
  });

  it('the toast host passes the kind to its card', () => {
    const src = readFileSync('src/components/ui/toast.tsx', 'utf8');
    expect(src).toContain('toastLook(');
  });
});
