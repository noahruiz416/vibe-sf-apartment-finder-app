import { X } from "lucide-react";
import { type ReactNode, useEffect, useRef } from "react";

interface Props {
  title: string;
  onClose: () => void;
  /** Sits opposite the close button. */
  action?: ReactNode;
  /** Stays in view while the rest scrolls. */
  footer?: ReactNode;
  children: ReactNode;
}

/** A sheet that slides up on a phone and sits in the middle of a bigger screen. */
export function Dialog({ title, onClose, action, footer, children }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => void ref.current!.showModal(), []);
  const pressed = useRef(false); // outside the sheet. Selecting text can end there, so where it started counts.
  return (
    <dialog ref={ref} aria-label={title} onClose={onClose} 
      onPointerDown={(e) => { pressed.current = e.target === ref.current; }}
      onClick={(e) => pressed.current && e.target === ref.current && ref.current.close()}>
      <div className="sheet">
        <div className="sheet-head">
          <div>{action}</div>
          <h2>{title}</h2>
          <button className="icon close" aria-label="Close" onClick={() => ref.current!.close()}><X /></button>
        </div>
        <div className="sheet-body">{children}</div>
        {footer && <div className="sheet-foot">{footer}</div>}
      </div>
    </dialog>
  );
}
