import { describe, expect, it } from 'vitest';
import type { Task } from '../../contracts/tasks.ts';
import { taskStore } from './task-store.ts';

const task = { id: '3f1d2c4e-0b1a-4c3d-8e5f-6a7b8c9d0e1f' } as Task;

describe('task store (M23-12)', () => {
  it('forgets the old client project’s time zone with its tasks', () => {
    taskStore.load([task], 'Asia/Dubai');
    expect(taskStore.zone()).toBe('Asia/Dubai');
    taskStore.clear();
    expect(taskStore.get(task.id)).toBeUndefined();
    expect(taskStore.zone()).toBe('UTC'); // never the last project's zone while the next list is on its way
  });
});
