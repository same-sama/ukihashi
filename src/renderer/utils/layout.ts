import type { FontSizePreference } from '../../shared/types';

export function chatFontSize(size?: FontSizePreference) {
  return size === 'compact' ? '13px' : size === 'comfortable' ? '15px' : '14px';
}

export function workspaceLayout(width: number, sidebar: number, inspector: number, split: boolean) {
  const sidebarWidth = split ? Math.min(sidebar, Math.max(196, width - 600)) : sidebar;
  const available = width - sidebarWidth - (split ? 680 : 420);
  const drawer = width < 1080 || available < 280;
  return { sidebarWidth, drawer, inspectorWidth: drawer ? inspector : Math.min(available, inspector) };
}
