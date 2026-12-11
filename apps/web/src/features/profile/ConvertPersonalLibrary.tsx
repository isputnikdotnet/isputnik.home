import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Globe, Lock, Replace } from "lucide-react";
import { api } from "../../api";
import { Button } from "../../shared/Button";
import { ConfirmDialog } from "../../shared/ConfirmDialog";
import { SegmentedControl } from "../../shared/SegmentedControl";

type Visibility = "private" | "public";

export interface ConvertResult {
  libraryId: string;
  newLibraryId: string | null;
  phones: number;
}

// Profile › My library: the owner turns their personal library into an ordinary Public or
// Private one (docs/library-ownership-duplicates-plan.md, part 1). Only the owner can: an
// admin may never make someone's private library one they can see. Made for an old phone
// history adopted before it was cleaned up — once ordinary, Duplicate cleanup reaches it.
export function ConvertPersonalLibrary({ name, makesNew, onConverted }: {
  name: string;
  /** A new, empty personal library takes its place (personal libraries are on, with a
   *  folder); otherwise the phones wait for an administrator to turn one on. */
  makesNew: boolean;
  onConverted: (result: ConvertResult, visibility: Visibility) => void;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [visibility, setVisibility] = useState<Visibility>("private");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const convert = async () => {
    setBusy(true);
    setError("");
    try {
      const result = await api<ConvertResult>("/api/profile/personal-library/release", {
        method: "POST",
        body: JSON.stringify({ visibility })
      });
      setOpen(false);
      onConverted(result, visibility);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("profile.myLibrary.convert.failed"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="my-library-convert" aria-labelledby="my-library-convert-heading">
      <h3 id="my-library-convert-heading">{t("profile.myLibrary.convert.heading")}</h3>
      <p className="opds-intro">{t("profile.myLibrary.convert.intro")}</p>
      <Button variant="secondary" compact onClick={() => { setVisibility("private"); setError(""); setOpen(true); }}>
        <Replace size={15} aria-hidden="true" />
        {t("profile.myLibrary.convert.action")}
      </Button>

      {open && (
        <ConfirmDialog
          title={t("profile.myLibrary.convert.confirmTitle", { name })}
          confirmLabel={t("profile.myLibrary.convert.confirmLabel")}
          busyLabel={t("profile.myLibrary.convert.converting")}
          rich
          busy={busy}
          error={error}
          onConfirm={() => void convert()}
          onCancel={() => setOpen(false)}
        >
          <p>{t("profile.myLibrary.convert.body")}</p>
          <SegmentedControl
            label={t("profile.myLibrary.convert.visibilityLabel")}
            value={visibility}
            onChange={setVisibility}
            disabled={busy}
            options={[
              { value: "private", label: t("profile.myLibrary.convert.private"), icon: <Lock size={14} aria-hidden="true" /> },
              { value: "public", label: t("profile.myLibrary.convert.public"), icon: <Globe size={14} aria-hidden="true" /> }
            ]}
          />
          <p>{visibility === "private" ? t("profile.myLibrary.convert.privateBody") : t("profile.myLibrary.convert.publicBody")}</p>
          <p>{t("profile.myLibrary.convert.adminsBody")}</p>
          <p>{makesNew ? t("profile.myLibrary.convert.phonesNew") : t("profile.myLibrary.convert.phonesWait")}</p>
        </ConfirmDialog>
      )}
    </section>
  );
}
