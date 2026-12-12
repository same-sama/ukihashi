import type { Message, TaskItem, WorktreeInfo } from '../../shared/types';

export function taskCodes(tasks: TaskItem[]) {
  return new Map(
    [...tasks]
      .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))
      .map((task, i) => [task.id, 'T-' + (i + 1)])
  );
}

export function taskMessages(task: TaskItem, messages: Message[]) {
  return messages.filter(
    ({ roomId, metadata: m }) =>
      roomId === task.roomId &&
      (m?.taskId === task.id ||
        m?.dispatchedTaskId === task.id ||
        (Array.isArray(m?.dispatchedTaskIds) && m.dispatchedTaskIds.includes(task.id)))
  );
}

// Never substitute the assignee's current branch for a different task's changes.
export function reviewTree(task: TaskItem, trees: WorktreeInfo[]) {
  return trees.find(
    (w) =>
      w.exists &&
      !w.id.startsWith('placeholder:') &&
      (!w.taskId || w.taskId === task.id) &&
      (task.worktreeId ? w.id === task.worktreeId : w.taskId === task.id)
  );
}
