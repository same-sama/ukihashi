import { defineMessages, translateFrom, type ResolvedLocale } from './i18n';
import type { AgentProfile, AgentProvider, Room } from './types';

const ROOM_LOCK_MESSAGES = defineMessages({
  modeLocked: {
    'zh-CN': '房间创建后不可切换主控/平级模式，请使用「交接到新房间」',
    'en-US': 'Room mode cannot be changed after creation. Use "Hand off to new room".',
    'ja-JP': 'ルーム作成後にリード／ピアモードは変更できません。「新しいルームへ引き継ぎ」を使用してください。',
  },
  peerNoLead: {
    'zh-CN': '平级模式房间不可指定主控，请使用「交接到新房间」',
    'en-US': 'Cannot assign a lead in peer mode. Use "Hand off to new room".',
    'ja-JP': 'ピアモードのルームではリードを指定できません。「新しいルームへ引き継ぎ」を使用してください。',
  },
  leadLocked: {
    'zh-CN': '主控创建后不可更换，如需更换主控请使用「交接到新房间」',
    'en-US': 'Lead cannot be replaced after creation. Use "Hand off to new room".',
    'ja-JP': 'リードは作成後に変更できません。変更するには「新しいルームへ引き継ぎ」を使用してください。',
  },
  leadRequired: {
    'zh-CN': '主控模式不能取消主控，如需更换主控请使用「交接到新房间」',
    'en-US': 'Cannot clear the lead in coordinator mode. Use "Hand off to new room".',
    'ja-JP': 'リードモードではリードを解除できません。変更するには「新しいルームへ引き継ぎ」を使用してください。',
  },
  leadProviderLocked: {
    'zh-CN': '主控引擎创建后不可切换（可随时更换模型与思考强度），如需更换主控请使用「交接到新房间」',
    'en-US':
      'Lead engine cannot be switched after creation (model and effort can still be changed). Use "Hand off to new room" to change the lead.',
    'ja-JP':
      'リードのエンジンは作成後に切り替えられません（モデルと推論強度は随時変更可）。リードを変更するには「新しいルームへ引き継ぎ」を使用してください。',
  },
  leadDeleteLocked: {
    'zh-CN': '主控成员不可删除，如需更换主控请使用「交接到新房间」',
    'en-US': 'Lead member cannot be removed. Use "Hand off to new room" to change the lead.',
    'ja-JP': 'リードメンバーは削除できません。変更するには「新しいルームへ引き継ぎ」を使用してください。',
  },
});

export function localizeRoomLockError(rawMessage: string, locale: ResolvedLocale = 'zh-CN'): string | null {
  if (rawMessage.includes('ROOM_LEAD_PROVIDER_LOCKED')) {
    return translateFrom(ROOM_LOCK_MESSAGES, locale, 'leadProviderLocked');
  }
  if (rawMessage.includes('ROOM_MODE_LOCKED')) {
    return translateFrom(ROOM_LOCK_MESSAGES, locale, 'modeLocked');
  }
  if (rawMessage.includes('ROOM_LEAD_LOCKED')) {
    return translateFrom(ROOM_LOCK_MESSAGES, locale, 'leadLocked');
  }
  return null;
}

export function isRoomLeadAgent(
  room: Pick<Room, 'mode' | 'leadAgentId'> | null | undefined,
  agent: Pick<AgentProfile, 'id' | 'role'> | null | undefined
): boolean {
  if (!room || room.mode !== 'coordinator' || !agent) return false;
  if (room.leadAgentId) return room.leadAgentId === agent.id;
  return agent.role === 'lead';
}

export function validateRoomUpdateLock(
  room: Pick<Room, 'mode' | 'leadAgentId'>,
  patch: Record<string, unknown>,
  existingAgentCount: number,
  locale: ResolvedLocale = 'zh-CN'
): void {
  if ('mode' in patch && patch.mode !== room.mode) {
    throw new Error(`ROOM_MODE_LOCKED: ${translateFrom(ROOM_LOCK_MESSAGES, locale, 'modeLocked')}`);
  }
  if (room.mode === 'peer' && 'leadAgentId' in patch && patch.leadAgentId) {
    throw new Error(`ROOM_MODE_LOCKED: ${translateFrom(ROOM_LOCK_MESSAGES, locale, 'peerNoLead')}`);
  }
  if (room.mode === 'coordinator' && 'leadAgentId' in patch) {
    const nextLeadId = patch.leadAgentId ?? null;
    if (room.leadAgentId && nextLeadId !== room.leadAgentId) {
      throw new Error(`ROOM_LEAD_LOCKED: ${translateFrom(ROOM_LOCK_MESSAGES, locale, 'leadLocked')}`);
    }
    if (!nextLeadId && existingAgentCount > 0) {
      throw new Error(`ROOM_LEAD_LOCKED: ${translateFrom(ROOM_LOCK_MESSAGES, locale, 'leadRequired')}`);
    }
  }
}

export function validateAgentProviderUpdateLock(
  room: Pick<Room, 'mode' | 'leadAgentId'> | null | undefined,
  existing: Pick<AgentProfile, 'id' | 'role' | 'provider'> | null | undefined,
  nextProvider: AgentProvider,
  locale: ResolvedLocale = 'zh-CN'
): void {
  if (existing && isRoomLeadAgent(room, existing) && existing.provider !== nextProvider) {
    throw new Error(
      `ROOM_LEAD_PROVIDER_LOCKED: ${translateFrom(ROOM_LOCK_MESSAGES, locale, 'leadProviderLocked')}`
    );
  }
}

export function validateAgentDeleteLock(
  room: Pick<Room, 'mode' | 'leadAgentId'> | null | undefined,
  agent: Pick<AgentProfile, 'id' | 'role'> | null | undefined,
  locale: ResolvedLocale = 'zh-CN'
): void {
  if (isRoomLeadAgent(room, agent)) {
    throw new Error(
      `ROOM_LEAD_LOCKED: ${translateFrom(ROOM_LOCK_MESSAGES, locale, 'leadDeleteLocked')}`
    );
  }
}
