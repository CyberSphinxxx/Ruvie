import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import {
  Bookmark, Check, CircleAlert, CircleCheck, Download, EyeOff, FolderCheck,
  Heart, Hourglass, ListCheck, ListMinus, Settings,
} from "lucide-react";
import atlas from "../assets/rui-reactions.png";
import "./ruiToast.css";

// Top-left corners of the 340px portraits on Rui’s 1448 × 1086 transparent sheet.
const frames = {
  worried: [30, 2], smitten: [384, 2], calm: [732, 2], wink: [1083, 2],
  reading: [30, 355], glasses: [384, 355], thinking: [732, 355], cool: [1083, 355],
  ticket: [30, 715], cheering: [384, 715], hush: [732, 715], folder: [1083, 715],
} as const;

const reactions = {
  success: { icon: Check, face: "wink" },
  favorite: { icon: Heart, face: "smitten" },
  unfavorite: { icon: Heart, face: "calm" },
  bookmark: { icon: Bookmark, face: "reading" },
  unbookmark: { icon: Bookmark, face: "calm" },
  download: { icon: Download, face: "cool" },
  loading: { icon: Hourglass, face: "thinking" },
  error: { icon: CircleAlert, face: "worried" },
  settings: { icon: Settings, face: "glasses" },
  list: { icon: ListCheck, face: "ticket" },
  remove: { icon: ListMinus, face: "calm" },
  complete: { icon: CircleCheck, face: "cheering" },
  hidden: { icon: EyeOff, face: "hush" },
  file: { icon: FolderCheck, face: "folder" },
} as const;

type Kind = keyof typeof reactions;

export function RuiReaction({ kind, className = "" }: { kind: Kind; className?: string }) {
  const { face } = reactions[kind];
  const [x, y] = frames[face];
  const scale = 100 / 340;
  return (
    <span aria-hidden="true" className={`rui-reaction ${className}`} data-reaction={face}>
      <img src={atlas} alt="" style={{
        width: `${1448 * scale}%`, left: `${-x * scale}%`, top: `${-y * scale}%`,
      }} />
    </span>
  );
}

type ShowToast = (message: string | null, kind?: Kind) => void;
interface Toast {
  id: number;
  message: string;
  kind: Kind;
  duration: number | null;
}

// A local owner keeps the toast inside a fullscreen reader or a modal.
export function useRuiToast() {
  const [toast, setToast] = useState<Toast | null>(null);
  const showToast = useCallback((message: string | null, kind: Kind = "success") => {
    if (!message) {
      setToast(null);
      return;
    }
    const minimum = kind === "error" ? 6000 : 2800;
    const duration = kind === "loading" ? null : Math.max(minimum, Math.min(message.length * 80, 10000));
    setToast(previous => ({ id: (previous?.id ?? 0) + 1, message, kind, duration }));
  }, []);

  useEffect(() => {
    if (!toast?.duration) return;
    const timer = window.setTimeout(() => setToast(null), toast.duration);
    return () => window.clearTimeout(timer);
  }, [toast]);

  return [toast, showToast] as const;
}

export const RuiFeedback = createContext<ShowToast | null>(null);

// Cards, Home and inline title actions share one slot, even if the card goes away.
export function RuiToastProvider({ children }: { children: ReactNode }) {
  const [toast, show] = useRuiToast();
  return (
    <RuiFeedback.Provider value={show}>
      {children}
      <RuiToast toast={toast} />
    </RuiFeedback.Provider>
  );
}

export function usePageToast() {
  const shared = useContext(RuiFeedback);
  const [toast, show] = useRuiToast();
  return [shared ? null : <RuiToast toast={toast} />, shared ?? show] as const;
}

export function RuiToast({ toast }: { toast: Toast | null }) {
  const Icon = toast && reactions[toast.kind].icon;
  return (
    <div className="rui-toast" role="status" aria-label="Rui" aria-atomic="true">
      {toast && Icon && (
        <div className="rui-toast-content" key={toast.id} data-kind={toast.kind}
          style={toast.duration ? { animationDuration: `${toast.duration}ms` } : undefined}>
          <div className="rui-toast-bubble">
            <span className="rui-toast-speaker" aria-hidden="true">
              Rui
              <Icon size={13} strokeWidth={2.5}
                fill={toast.kind === "favorite" || toast.kind === "bookmark" ? "currentColor" : "none"} />
            </span>
            <span dir="auto">{toast.message}</span>
            <svg className="rui-toast-tail" width="16" height="20" viewBox="0 0 16 20" aria-hidden="true">
              <path d="M0 0H1.5C1.5 6 7 11 14 13Q16 14 14 15C8 17 1.5 14 1.5 20H0" />
            </svg>
          </div>
          <RuiReaction className="rui-toast-portrait" kind={toast.kind} />
        </div>
      )}
    </div>
  );
}
