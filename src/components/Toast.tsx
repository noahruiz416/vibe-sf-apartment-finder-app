import { type ReactNode, useLayoutEffect, useState } from "react";
import { createPortal } from "react-dom";

/** A short message at the bottom. An open sheet covers the rest of the page and blocks it, so the message goes inside the sheet. */
export function Toast({ role, children }: { role: "alert" | "status"; children: ReactNode }) {
  const [place, setPlace] = useState<Element | null>(null);
  // After every change, because the sheet that holds the message can close first.
  useLayoutEffect(() => setPlace([...document.querySelectorAll("dialog[open]")].at(-1) ?? document.body));
  return place && createPortal(<div className="toast" role={role}>{children}</div>, place);
}
