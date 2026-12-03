import type { ReactNode } from "react";
import { Button } from "./Button";

// One icon out of a set, chosen inline: a grid of square toggle buttons, the chosen
// one filled (a document category's icon). Each option is a toggle button
// (aria-pressed) named for what it shows, in a labelled group — the same shape as
// SegmentedControl, for more options than a row holds.

export interface IconOption<T extends string> {
  value: T;
  /** What the icon shows, read out and shown on hover ("Piggy bank"). */
  label: string;
  icon: ReactNode;
}

export function IconPicker<T extends string>({ label, value, options, onChange, disabled = false }: {
  /** What the choice is about, read out for the group ("Icon"). */
  label: string;
  value: T | null;
  options: IconOption<T>[];
  onChange: (value: T) => void;
  disabled?: boolean;
}) {
  return (
    <div className="icon-picker" role="group" aria-label={label}>
      {options.map((option) => (
        <Button
          key={option.value}
          variant="bare"
          className={option.value === value ? "icon-picker-option active" : "icon-picker-option"}
          aria-pressed={option.value === value}
          aria-label={option.label}
          title={option.label}
          disabled={disabled}
          onClick={() => onChange(option.value)}
        >
          {option.icon}
        </Button>
      ))}
    </div>
  );
}
