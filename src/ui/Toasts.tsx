import { useApp } from '../store';
import { IconClose } from './icons';

export function Toasts() {
  const toasts = useApp((s) => s.toasts);
  const dismiss = useApp((s) => s.dismissToast);
  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast toast-${t.kind}`}>
          <span className="toast-msg">{t.message}</span>
          {t.link && (
            <a className="toast-link" href={t.link.href} target="_blank" rel="noreferrer">
              {t.link.label}
            </a>
          )}
          {t.action && (
            <button
              type="button"
              className="toast-link"
              onClick={() => {
                t.action!.run();
                dismiss(t.id);
              }}
            >
              {t.action.label}
            </button>
          )}
          <button type="button" className="toast-close" aria-label="Dismiss" onClick={() => dismiss(t.id)}>
            <IconClose width={14} height={14} />
          </button>
        </div>
      ))}
    </div>
  );
}
