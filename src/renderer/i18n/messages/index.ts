import { attentionMessages } from './attention';
import { nativeAccessMessages } from './native-access';
import type { MessageCatalog } from '../../../shared/i18n';
import { appMessages } from './app';
import { chatMessages } from './chat';
import { creationMessages } from './creation';
import { modalsMessages } from './modals';
import { navigationMessages } from './navigation';
import { runsMessages } from './runs';
import { settingsMessages } from './settings';
import { tasksMessages } from './tasks';
import { toolsMessages } from './tools';

export {
  attentionMessages,
  nativeAccessMessages,
  appMessages,
  chatMessages,
  creationMessages,
  modalsMessages,
  navigationMessages,
  runsMessages,
  settingsMessages,
  tasksMessages,
  toolsMessages,
};

export const ALL_MESSAGE_CATALOGS: Record<string, MessageCatalog> = {
  attention: attentionMessages,
  nativeAccess: nativeAccessMessages,
  app: appMessages,
  chat: chatMessages,
  creation: creationMessages,
  modals: modalsMessages,
  navigation: navigationMessages,
  runs: runsMessages,
  settings: settingsMessages,
  tasks: tasksMessages,
  tools: toolsMessages,
};
