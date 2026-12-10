import { useTranslation } from "react-i18next";
import { ChoiceGroup } from "../../../shared/ChoiceGroup";
import { Field } from "../../../shared/Field";

// The server address phones are told (owner, 2026-12-10): ONE real address, saved,
// shown as itself. The address this page is open at is offered first and recommended
// (the browser just reached the server with it, and a container can't see it); any
// other can be typed instead. The setup wizard and Device Sync's Change window both
// draw this, so the choice reads the same in both places.

export type AddressMode = "here" | "other";

export interface AddressAnswer {
  mode: AddressMode;
  /** What is typed under "Another address". */
  text: string;
}

/** The first answer to show: the saved address when there is one, else this page's. */
export function initialAddressAnswer(saved: string | null, here: string | null): AddressAnswer {
  if (saved && saved !== here) return { mode: "other", text: saved };
  if (here) return { mode: "here", text: "" };
  return { mode: "other", text: saved ?? "" };
}

/** The address the answer saves, or null while it is not a usable one. */
export function chosenAddress(answer: AddressAnswer, here: string | null): string | null {
  const address = answer.mode === "here" ? here : answer.text.trim();
  return address && /^https?:\/\/\S+$/i.test(address) ? address : null;
}

export function ServerAddressChoice({ here, value, onChange, disabled, className }: {
  /** The home-network address this page is open at (homeAddress.ts), or null. */
  here: string | null;
  value: AddressAnswer;
  onChange: (next: AddressAnswer) => void;
  disabled?: boolean;
  className?: string;
}) {
  const { t } = useTranslation(["controlAdmin"]);
  return (
    <ChoiceGroup<AddressMode>
      legend={t("controlAdmin:deviceSync.address.legend")}
      className={["server-address-choice", className].filter(Boolean).join(" ")}
      value={value.mode}
      onChange={(mode) => onChange({ ...value, mode })}
      disabled={disabled}
      options={[
        here
          ? {
            value: "here",
            label: here,
            description: t("controlAdmin:deviceSync.address.hereBody"),
            badge: t("controlAdmin:deviceSync.setup.recommended")
          }
          : {
            value: "here",
            label: t("controlAdmin:deviceSync.address.hereNone"),
            disabled: true,
            note: t("controlAdmin:deviceSync.address.hereNoneNote")
          },
        {
          value: "other",
          label: t("controlAdmin:deviceSync.address.otherLabel"),
          description: t("controlAdmin:deviceSync.address.otherBody"),
          detail: (
            <Field
              label={t("controlAdmin:deviceSync.address.field")}
              value={value.text}
              onChange={(text) => onChange({ ...value, text })}
              placeholder="http://192.168.2.10:4000"
              required={false}
            />
          )
        }
      ]}
    />
  );
}
