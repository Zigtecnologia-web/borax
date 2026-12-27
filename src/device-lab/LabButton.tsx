import {
  useLayoutEffect,
  useRef,
  useState,
  type ComponentPropsWithoutRef,
} from "react";
import { createPortal } from "react-dom";

type Props = ComponentPropsWithoutRef<"button"> & { "aria-label": string };

export function LabButton(props: Props) {
  const button = useRef<HTMLButtonElement>(null);
  const tip = useRef<HTMLSpanElement>(null);
  const [open, setOpen] = useState(false);
  const label = props["aria-label"];

  useLayoutEffect(() => {
    if (!open) return;
    const anchor = button.current!;
    const bubble = tip.current!;
    function position() {
      const rect = anchor.getBoundingClientRect();
      const center = rect.left + rect.width / 2;
      const width = bubble.offsetWidth;
      const left = Math.max(
        8,
        Math.min(center - width / 2, window.innerWidth - width - 8),
      );
      bubble.style.left = `${left}px`;
      bubble.style.top = `${rect.bottom + 9}px`;
      bubble.style.setProperty("--arrow", `${center - left}px`);
    }
    function dismiss() {
      setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") dismiss();
    }
    position();
    window.addEventListener("keydown", onKey);
    window.addEventListener("scroll", dismiss, true);
    window.addEventListener("resize", dismiss);
    window.addEventListener("blur", dismiss);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", dismiss, true);
      window.removeEventListener("resize", dismiss);
      window.removeEventListener("blur", dismiss);
    };
  }, [open, label]);

  return (
    <>
      <button
        {...props}
        ref={button}
        onPointerEnter={(event) => {
          if (event.pointerType !== "touch") setOpen(true);
        }}
        onPointerLeave={() => setOpen(false)}
        onPointerDown={() => setOpen(false)}
        onFocus={(event) =>
          setOpen(event.currentTarget.matches(":focus-visible"))
        }
        onBlur={() => setOpen(false)}
      />
      {open &&
        createPortal(
          <span ref={tip} role="tooltip" className="labTooltip">
            {label}
          </span>,
          document.body,
        )}
    </>
  );
}
