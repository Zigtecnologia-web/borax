import { useId } from "react";

export function SettingsSwitch({
  on,
  label,
  detail,
  change,
  disabled,
}: {
  on: boolean;
  label: string;
  detail?: string;
  change: (on: boolean) => void;
  disabled?: boolean;
}) {
  const detailId = useId();
  return (
    <button
      className="row"
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      aria-describedby={detail ? detailId : undefined}
      disabled={disabled}
      onClick={() => change(!on)}
    >
      <span>
        {label}
        {detail && <small id={detailId}>{detail}</small>}
      </span>
      <span className="switchTrack" aria-hidden="true" />
    </button>
  );
}
