// askConfirm(): the app's "are you sure?" in place of the browser's confirm(). That one shows
// the domain as its title, ignores RTL and looks foreign inside the installed app.
//
//   if (!(await askConfirm({ message: 'לצאת מהתוכנית?', confirmText: 'יציאה' }))) return;
//
// The dialog itself is <ConfirmHost /> (components/ConfirmDialog.tsx), mounted once in App.

export interface ConfirmOptions {
  message: string;
  /** Short heading above the message. */
  title?: string;
  /** Text of the confirm button. Default "אישור". */
  confirmText?: string;
  cancelText?: string;
  /** Red confirm button, for deletes and other things that can't be undone. */
  danger?: boolean;
}

export type ConfirmRequest = ConfirmOptions & { resolve: (ok: boolean) => void };

let show: ((req: ConfirmRequest) => void) | null = null;

/** Called by ConfirmHost on mount; returns the unregister function. */
export function registerConfirmHost(fn: (req: ConfirmRequest) => void): () => void {
  show = fn;
  return () => { if (show === fn) show = null; };
}

/** Resolves true on confirm, false on cancel / Esc / backdrop. Falls back to confirm() if no host is mounted. */
export function askConfirm(opts: ConfirmOptions | string): Promise<boolean> {
  const o = typeof opts === 'string' ? { message: opts } : opts;
  const host = show;
  if (!host) return Promise.resolve(globalThis.confirm(o.message));
  return new Promise(resolve => host({ ...o, resolve }));
}
