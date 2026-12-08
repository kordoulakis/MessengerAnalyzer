import { useId } from "react";

/** `value` is 0..1; leave it out when the length of the work is unknown. */
export function Progress({ label, value }: { label: string; value?: number }) {
  const id = useId();
  const determinate = value !== undefined;
  const pct = determinate ? Math.round(Math.min(1, Math.max(0, value)) * 100) : undefined;
  return (
    <div className="progress">
      <div id={id} className="t-small progress-label">
        {label}
      </div>
      <div
        role="progressbar"
        aria-labelledby={id}
        aria-valuemin={determinate ? 0 : undefined}
        aria-valuemax={determinate ? 100 : undefined}
        aria-valuenow={pct}
        className={`progress-track${determinate ? "" : " indeterminate"}`}
      >
        <div className="progress-fill" style={determinate ? { width: `${pct}%` } : undefined} />
      </div>
    </div>
  );
}
