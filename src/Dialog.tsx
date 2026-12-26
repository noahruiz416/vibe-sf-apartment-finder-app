import { type ReactNode, useEffect, useRef } from "react";

export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => ref.current!.showModal(), []);
  return (
    <dialog ref={ref} onClose={onClose}>
      <div className="panel-head">
        <h2>{title}</h2>
        <button onClick={() => ref.current!.close()}>Close</button>
      </div>
      {children}
    </dialog>
  );
}
