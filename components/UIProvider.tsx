import { useRestartBlocker } from '../hooks/useRestartBlocker';
import React, { createContext, useContext, useEffect, useId, useRef, useState, useCallback, ReactNode } from 'react';
import { X, CheckCircle, AlertTriangle, Info, AlertOctagon } from 'lucide-react';
import Spinner from './ui/Spinner';
import { ProgressBar } from './ui/kit';
import { AnimatePresence, useIsPresent } from 'motion/react';
import * as m from 'motion/react-m';
import MotionRoot from './ui/MotionRoot';
import { transition } from './ui/motion';

type ToastType = 'success' | 'error' | 'info' | 'warning';

export interface NoticeOptions {
  /** The same id updates the notice in place. */
  id: string;
  /** `progress` has a moving mark and stays until it is replaced or dismissed. */
  type: ToastType | 'progress';
  message: string;
  detail?: string;
  /** 0–100 */
  progress?: number;
  action?: { label: string; onClick: () => void };
  /** Stays until the user answers it. */
  persistent?: boolean;
  /** Closed by the user, or its time ran out. Not called by `dismiss`. */
  onClose?: () => void;
}

type Toast = Omit<NoticeOptions, 'id'> & { id: string };

export interface ConfirmOptions {
  title?: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  thirdOptionText?: string;
  confirmDisabled?: boolean;
  isDestructive?: boolean;
}

interface UIContextType {
  showToast: (message: string, type?: ToastType) => void;
  confirm: (options: ConfirmOptions) => Promise<boolean | null>;
  notify: (notice: NoticeOptions) => void;
  dismiss: (id: string) => void;
}

/** Problems stay long enough to be read; confirmations get out of the way. */
const TOAST_DURATION_MS: Record<ToastType, number> = { success: 4000, info: 5000, warning: 8000, error: 10000 };

const TOAST_STYLE: Record<NoticeOptions['type'], { icon: typeof Info; accent: string; tile: string }> = {
  success: { icon: CheckCircle, accent: 'bg-emerald-500', tile: 'bg-emerald-50 text-emerald-700' },
  error: { icon: AlertOctagon, accent: 'bg-red-500', tile: 'bg-red-50 text-red-700' },
  warning: { icon: AlertTriangle, accent: 'bg-amber-500', tile: 'bg-amber-50 text-amber-700' },
  info: { icon: Info, accent: 'bg-slate-700', tile: 'bg-slate-100 text-slate-700' },
  progress: { icon: Spinner, accent: 'bg-sky-500', tile: 'bg-sky-50 text-sky-700' },
};

function ToastCard({ toast, onClose }: { toast: Toast; onClose: () => void }) {
  const { icon: ToastIcon, accent, tile } = TOAST_STYLE[toast.type];
  // Nothing disappears while it is being read or its button is about to be pressed.
  const [held, setHeld] = useState(false);
  // While it fades out it is already answered: no clock, no second press.
  const present = useIsPresent();
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const duration = toast.type === 'progress' || toast.persistent ? null : TOAST_DURATION_MS[toast.type] + (toast.action ? 6000 : 0);
  useEffect(() => {
    if (duration === null || held || !present) return undefined;
    const timer = setTimeout(() => closeRef.current(), duration);
    return () => clearTimeout(timer);
  }, [duration, held, present, toast.type, toast.message]);

  return (
    <div
      inert={!present}
      role={toast.type === 'error' || toast.type === 'warning' ? 'alert' : 'status'}
      onPointerEnter={(event) => { if (event.pointerType === 'mouse') setHeld(true); }}
      onPointerLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
      className="pointer-events-auto relative flex w-full items-start gap-3 overflow-hidden rounded-2xl border border-slate-200 bg-white py-3 pl-4 pr-3 shadow-xl shadow-slate-900/10 animate-in slide-in-from-bottom-5 fade-in duration-300 md:w-96"
    >
      <span className={`absolute inset-y-0 left-0 w-1 ${accent}`} aria-hidden />
      <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg ${tile}`}><ToastIcon size={18} /></span>
      <div className="min-w-0 flex-1 self-center">
        <p className="break-words text-sm font-semibold leading-snug text-slate-800">{toast.message}</p>
        {toast.detail ? <p className="mt-0.5 break-words text-xs leading-snug tabular-nums text-slate-500">{toast.detail}</p> : null}
        {toast.progress !== undefined ? <ProgressBar className="mt-2" tone="info" value={toast.progress} label={toast.message} /> : null}
        {toast.action ? (
          <button type="button" onClick={toast.action.onClick} className="-ml-2 mt-1 inline-flex min-h-8 items-center rounded-lg px-2 text-sm font-semibold text-laurel-700 transition-colors hover:bg-laurel-50 max-md:min-h-11">
            {toast.action.label}
          </button>
        ) : null}
      </div>
      <button
        type="button"
        aria-label="Κλείσιμο ειδοποίησης"
        onClick={onClose}
        className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
      >
        <X size={16} />
      </button>
    </div>
  );
}

const UIContext = createContext<UIContextType | undefined>(undefined);

export const useUI = () => {
  const context = useContext(UIContext);
  if (!context) throw new Error('useUI must be used within UIProvider');
  return context;
};

export const UIProvider = ({ children }: { children?: ReactNode }) => {
  // Toast State
  const [toasts, setToasts] = useState<Toast[]>([]);
  
  // Confirm Dialog State
  const [confirmState, setConfirmState] = useState<{
    isOpen: boolean;
    options: ConfirmOptions;
    resolve: ((value: boolean | null) => void) | null;
  }>({
    isOpen: false,
    options: { message: '' },
    resolve: null,
  });
    useRestartBlocker({ label: 'Επιβεβαίωση ενέργειας', busy: confirmState.isOpen });


  const showToast = useCallback((message: string, type: ToastType = 'info') => {
    const id = Math.random().toString(36).substring(2, 9);
    // The same message twice in a row replaces itself instead of piling up.
    setToasts((prev) => [...prev.filter((t) => t.message !== message || t.type !== type), { id, message, type }]);
  }, []);

  const notify = useCallback((notice: NoticeOptions) => {
    setToasts((prev) => prev.some((t) => t.id === notice.id) ? prev.map((t) => t.id === notice.id ? notice : t) : [...prev, notice]);
  }, []);
  const dismiss = useCallback((id: string) => {
    setToasts((prev) => prev.some((t) => t.id === id) ? prev.filter((t) => t.id !== id) : prev);
  }, []);

  const confirm = useCallback((options: ConfirmOptions) => {
    return new Promise<boolean | null>((resolve) => {
      setConfirmState({
        isOpen: true,
        options,
        resolve,
      });
    });
  }, []);

  const handleConfirm = (result: boolean | null) => {
    if (confirmState.resolve) {
      // Backward-compat: when no thirdOptionText, cancel still resolves false (old behavior).
      // When thirdOptionText IS present, cancel resolves null so callers can distinguish.
      const resolved = (result === null && !confirmState.options.thirdOptionText) ? false : result;
      confirmState.resolve(resolved);
    }
    setConfirmState((prev) => ({ ...prev, isOpen: false }));
  };

  const dialogTitleId = useId();
  const dialogMessageId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const cancelButtonRef = useRef<HTMLButtonElement>(null);
  const confirmButtonRef = useRef<HTMLButtonElement>(null);
  const handleConfirmRef = useRef(handleConfirm);
  handleConfirmRef.current = handleConfirm;

  useEffect(() => {
    if (!confirmState.isOpen) return;
    const previousFocus = document.activeElement as HTMLElement | null;
    // Enter must never delete something by accident, so destructive questions start on "cancel".
    const safeStart = confirmState.options.isDestructive || confirmState.options.confirmDisabled;
    (safeStart ? cancelButtonRef : confirmButtonRef).current?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        handleConfirmRef.current(null);
      } else if (event.key === 'Tab') {
        const buttons = [...(dialogRef.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])];
        if (buttons.length === 0) return;
        const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
        event.preventDefault();
        buttons[(index + (event.shiftKey ? -1 : 1) + buttons.length) % buttons.length].focus();
      }
    };
    // Capture: the dialog underneath must not also react to Escape.
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      previousFocus?.focus?.();
    };
  }, [confirmState.isOpen, confirmState.options]);

  return (
    <UIContext.Provider value={{ showToast, confirm, notify, dismiss }}>
      <MotionRoot>
      {children}

      {/* Centred: totals and save buttons sit bottom right, live notifications bottom left. Above every dialog, and clear of the bottom navigation on phones. */}
      <div className="fixed inset-x-4 bottom-[calc(5.5rem+env(safe-area-inset-bottom,0px))] z-10001 flex flex-col items-center gap-2.5 pointer-events-none md:inset-x-0 md:bottom-6 print:hidden">
        <AnimatePresence initial={false}>
          {/* The outer box closes gaps and fades out; the card inside makes its own entrance in CSS. */}
          {toasts.map((toast) => (
            <m.div key={toast.id} layout="position" exit={{ opacity: 0, y: 8, transition: transition('leave') }} transition={transition('settle')} className="flex w-full justify-center">
              <ToastCard toast={toast} onClose={() => { dismiss(toast.id); toast.onClose?.(); }} />
            </m.div>
          ))}
        </AnimatePresence>
      </div>

      {/* Custom Confirm Modal - Added print:hidden */}
      {confirmState.isOpen && (
        <div className="fixed inset-0 z-10000 flex items-center justify-center p-4 bg-slate-950/45 animate-in fade-in duration-200 print:hidden">
          <div ref={dialogRef} role="alertdialog" aria-modal="true" aria-labelledby={dialogTitleId} aria-describedby={dialogMessageId} className="bg-white rounded-3xl shadow-2xl max-w-md w-full max-h-[calc(100dvh-2rem)] overflow-y-auto p-6 animate-in zoom-in-95 duration-200">
            <div className={`flex items-center gap-3 mb-4 ${confirmState.options.isDestructive ? 'text-red-600' : 'text-slate-800'}`}>
              <div className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${confirmState.options.isDestructive ? 'bg-red-50' : 'bg-laurel-100 text-laurel-700'}`}>
                {confirmState.options.isDestructive ? <AlertTriangle size={19} /> : <Info size={19} />}
              </div>
              <h3 id={dialogTitleId} className="font-display text-lg font-bold">{confirmState.options.title || 'Επιβεβαίωση'}</h3>
            </div>
            
            <p id={dialogMessageId} className="text-slate-600 mb-6 leading-relaxed whitespace-pre-line">
              {confirmState.options.message}
            </p>
            
            <div className={confirmState.options.thirdOptionText
              ? 'flex flex-col gap-2'
              : 'flex justify-end gap-3 flex-wrap'}>
              <button
                type="button"
                ref={cancelButtonRef}
                onClick={() => handleConfirm(null)}
                className={confirmState.options.thirdOptionText
                  ? 'w-full min-h-[44px] px-5 py-3 rounded-xl text-slate-600 hover:bg-slate-50 font-medium transition-colors'
                  : 'px-5 py-2.5 rounded-xl text-slate-600 hover:bg-slate-50 font-medium transition-colors'}
              >
                {confirmState.options.cancelText || 'Ακύρωση'}
              </button>
              {confirmState.options.thirdOptionText && (
                <button
                  onClick={() => handleConfirm(false)}
                  className="w-full min-h-[44px] px-5 py-3 rounded-xl text-slate-700 bg-slate-100 hover:bg-slate-200 font-medium transition-colors"
                >
                  {confirmState.options.thirdOptionText}
                </button>
              )}
              <button
                type="button"
                ref={confirmButtonRef}
                onClick={() => handleConfirm(true)}
                disabled={confirmState.options.confirmDisabled}
                className={`
                  ${confirmState.options.thirdOptionText ? 'w-full min-h-[44px] py-3 justify-center' : ''}
                  px-5 py-2.5 rounded-xl text-white font-semibold transition-colors flex items-center gap-2
                  ${confirmState.options.confirmDisabled
                    ? 'bg-slate-200 text-slate-500 cursor-not-allowed'
                    : confirmState.options.isDestructive
                    ? 'bg-red-700 hover:bg-red-800'
                    : 'bg-laurel-600 hover:bg-laurel-700'}
                `}
              >
                {confirmState.options.confirmText || 'Εντάξει'}
              </button>
            </div>
          </div>
        </div>
      )}
      </MotionRoot>
    </UIContext.Provider>
  );
};
