import { useId, type ReactNode, type Ref } from "react";

export function LabDialog({
  ref,
  onCancel,
  icon,
  title,
  description,
  children,
  actions,
}: {
  onCancel?: () => void;
  ref: Ref<HTMLDialogElement>;
  icon: ReactNode;
  title: string;
  description: string;
  children: ReactNode;
  actions: ReactNode;
}) {
  const titleId = useId();
  const infoId = useId();
  return (
    <dialog
      ref={ref}
      onCancel={onCancel}
      className="labDialog"
      aria-labelledby={titleId}
      aria-describedby={infoId}
    >
      <span>{icon}</span>
      <h2 id={titleId}>{title}</h2>
      <p id={infoId}>{description}</p>
      {children}
      <div>{actions}</div>
    </dialog>
  );
}
