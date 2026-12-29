import { tStatic } from '../i18n';
import { appMessages } from '../i18n/messages/app';

// Native modal focus isolation also works over a task review in the top layer.
function promptUser(message: string, confirm: boolean): Promise<boolean> {
  const dialog = document.createElement('dialog');
  dialog.className = 'ukihashi-floating m-auto w-[min(420px,90vw)] rounded-2xl p-5 text-sm text-[var(--ag-text)] backdrop:bg-black/50';
  dialog.setAttribute('aria-label', message);
  const body = document.createElement('p');
  body.className = 'whitespace-pre-wrap break-words leading-relaxed';
  body.textContent = message;
  const actions = document.createElement('div');
  actions.className = 'mt-5 flex justify-end gap-2';
  const button = (label: string, accept: boolean) => {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'rounded-lg px-3 py-1.5 text-xs ' + (accept
      ? 'bg-[var(--ag-primary-bg)] text-[var(--ag-primary-text)]'
      : 'hover:bg-[var(--ag-hover)]');
    el.textContent = label;
    el.onclick = () => dialog.close(accept ? 'confirm' : 'cancel');
    actions.append(el);
  };
  if (confirm) button(tStatic(appMessages, 'cancel'), false);
  button(tStatic(appMessages, confirm ? 'confirmAction' : 'close'), true);
  dialog.append(body, actions);
  dialog.onkeydown = (event) => event.stopPropagation();
  document.body.append(dialog);
  return new Promise(resolve => {
    dialog.onclose = () => {
      dialog.remove();
      resolve(dialog.returnValue === 'confirm');
    };
    dialog.showModal();
  });
}

export const confirmAction = (message: string) => promptUser(message, true);
export const showError = (message: string) => promptUser(message, false);
