import React from 'react';
import type { TaskItem } from '../../shared/types';

export interface WorkspaceActionsValue {
  tasks: TaskItem[];
  codes: Map<string, string>;
  open: (task: TaskItem) => void;
}

export const WorkspaceActions = React.createContext<WorkspaceActionsValue | null>(null);
