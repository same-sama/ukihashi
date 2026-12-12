import { describe, expect, it } from 'vitest';
import type { TaskItem, Message, WorktreeInfo } from '../src/shared/types';
import { reviewTree, taskCodes, taskMessages } from '../src/renderer/utils/workspace';

describe('task references and review', () => {
  const task = {
    roomId: 'room',
    id: 'task',
    assignedAgentId: 'claude',
    createdAt: '2026-12-10',
  } as TaskItem;
  const bound = { id: 'branch', exists: true, taskId: 'task', agentId: 'claude' } as WorktreeInfo;
  it('never previews another task from the same agent', () => {
    const other = { ...bound, id: 'other', taskId: 'previous', isActiveForAgent: true };
    expect(reviewTree(task, [other, bound])).toBe(bound);
    expect(reviewTree(task, [other])).toBeUndefined();
    expect(reviewTree({ ...task, worktreeId: 'missing' }, [bound])).toBeUndefined();
    expect(reviewTree({ ...task, worktreeId: 'other' }, [other])).toBeUndefined();
    expect(
      reviewTree(task, [
        { ...bound, exists: false },
        { ...bound, id: 'placeholder:1' },
      ])
    ).toBeUndefined();
    expect(reviewTree({ ...task, worktreeId: 'branch' }, [{ ...bound, taskId: null }])?.id).toBe(
      'branch'
    );
  });
  it('only shows explicitly associated activity from this room', () => {
    const messages = [
      { taskId: 'task' },
      { dispatchedTaskId: 'task' },
      { dispatchedTaskIds: ['task'] },
      { taskId: 'another' },
      { dispatchedTaskIds: 'task' },
      {},
    ].map(
      (metadata, id) =>
        ({ id, metadata, author: 'Claude', body: 'same title', roomId: 'room' }) as Message
    );
    expect(
      taskMessages(task, [...messages, { ...messages[0], roomId: 'other' }]).map((m) => m.id)
    ).toEqual([0, 1, 2]);
  });
  it('uses the same task numbers after filtering, without mutating the source', () => {
    const tasks = [{ ...task, id: 'new', createdAt: '2026-12-12' }, task];
    expect([...taskCodes(tasks)]).toEqual([
      ['task', 'T-1'],
      ['new', 'T-2'],
    ]);
    expect(tasks[0].id).toBe('new');
  });
});
