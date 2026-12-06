import { Fragment, useId, type ReactNode } from "react";

// A radio group where each option carries its own explanation — for the handful
// of places that ask the user to pick between approaches (which second factor to
// use, …) rather than between bare values, which is SelectMenu's job.
// Options are rendered as cards so the description is part of the target.

export interface Choice<T extends string> {
  value: T;
  label: string;
  description?: string;
  icon?: ReactNode;
  /** Renders the option but blocks selecting it; explain why in `note`. */
  disabled?: boolean;
  note?: string;
  /** A short tag on the card's right: "Recommended", "Found", "You are here". */
  badge?: string;
  /**
   * A control the option needs once it is picked (a folder name, an amount) —
   * shown under the card while it is selected. It sits outside the card's
   * <label> so a click in it doesn't read as a click on the radio.
   */
  detail?: ReactNode;
}

export function ChoiceGroup<T extends string>({
  legend,
  options,
  value,
  onChange,
  disabled = false,
  className
}: {
  legend: string;
  options: Choice<T>[];
  value: T;
  onChange: (value: T) => void;
  disabled?: boolean;
  className?: string;
}) {
  const name = useId();

  return (
    <fieldset className={["choice-group", className].filter(Boolean).join(" ")}>
      <legend>{legend}</legend>
      {options.map((option) => (
        <Fragment key={option.value}>
          <label
            className={`choice${value === option.value ? " is-selected" : ""}${option.disabled ? " is-disabled" : ""}`}
          >
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={value === option.value}
              disabled={disabled || option.disabled}
              onChange={() => onChange(option.value)}
            />
            {option.icon && <span className="choice-icon" aria-hidden="true">{option.icon}</span>}
            <span className="choice-body">
              <span className="choice-label">{option.label}</span>
              {option.description && <span className="choice-description">{option.description}</span>}
              {option.note && <span className="choice-note">{option.note}</span>}
            </span>
            {option.badge && <span className="choice-badge">{option.badge}</span>}
          </label>
          {option.detail && value === option.value && (
            <div className="choice-detail">{option.detail}</div>
          )}
        </Fragment>
      ))}
    </fieldset>
  );
}

/**
 * One on/off choice drawn as the same card — for a setting a wizard asks about
 * ("Members may have a personal library") or each of a few things to include (which
 * networks). Several in a row make a pick-any list; the caller keeps the values.
 */
export function CheckChoice({ label, description, badge, checked, onChange, disabled = false, children }: {
  label: string;
  description?: ReactNode;
  badge?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  /** Shown under the card while it is ticked, as a ChoiceGroup option's `detail`. */
  children?: ReactNode;
}) {
  return (
    <>
      <label className={`choice choice-check${checked ? " is-selected" : ""}${disabled ? " is-disabled" : ""}`}>
        <input type="checkbox" checked={checked} disabled={disabled} onChange={(event) => onChange(event.target.checked)} />
        <span className="choice-body">
          <span className="choice-label">{label}</span>
          {description && <span className="choice-description">{description}</span>}
        </span>
        {badge && <span className="choice-badge">{badge}</span>}
      </label>
      {children && checked && <div className="choice-detail">{children}</div>}
    </>
  );
}
