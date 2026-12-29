import type { Message } from './types';

export function runReason(message: Message) {
  const body = message.body;
  const code = message.metadata?.errorCode;
  if (code === 'aborted') return 'runStopped';
  if (/hit your usage limit|usage_limit_reached|insufficient_quota|exceeded your current quota|quota exhausted|额度已用完/i.test(body)) return 'runQuota';
  if (/rate.limit|too many requests|请求过于频繁/i.test(body)) return 'runRate';
  if (code === 'quota') return 'runLimited';
  if (/context length|maximum context|上下文超限/i.test(body)) return 'runContext';
  if (code === 'session_expired' || /无法恢复.*历史对话|thread already has an active writer/i.test(body)) return 'runResume';
  if (code === 'timeout' || /timed? ?out|超时/i.test(body)) return 'runTimeout';
  if (code === 'auth') return 'runAuth';
  if (code === 'not_found') return 'runUnavailable';
  return 'runFailed';
}

// Only display an explicit provider time. Never infer the reset from the plan.
export function retryTime(body: string) {
  return body.match(/try again (?:at|after) ((?:(?:[a-z]{3,9} \d{1,2}(?:,? \d{4})?,? |\d{4}-\d{2}-\d{2}[T ])(?:at )?)?\d{1,2}:\d{2}(?::\d{2})?(?: ?[ap]m)?(?: ?(?:UTC|GMT|Z|[+-]\d\d:\d\d))?)/i)?.[1];
}
