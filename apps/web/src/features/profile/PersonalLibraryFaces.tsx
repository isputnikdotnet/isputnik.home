import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ScanFace } from "lucide-react";
import { api } from "../../api";
import { Button } from "../../shared/Button";
import { ConfirmDialog } from "../../shared/ConfirmDialog";

export interface MyLibraryFaces {
  /** An administrator allows face recognition in personal libraries. */
  allowed: boolean;
  enabled: boolean;
}

// Profile › My library: the owner's face-recognition switch (docs/personal-faces-plan.md,
// F1). Off by default, and offered only once an administrator allows it. On, the
// library's faces join the family's People for the owner alone; off removes what the
// scan found and keeps hand tags. Both ways are confirmed, each saying who sees what.
export function PersonalLibraryFaces({ name, faces, onChanged }: {
  name: string;
  faces: MyLibraryFaces;
  onChanged: () => void;
}) {
  const { t } = useTranslation();
  const [confirm, setConfirm] = useState<"on" | "off" | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const change = async (enabled: boolean) => {
    setBusy(true);
    setError("");
    try {
      await api("/api/profile/personal-library/faces", { method: "PUT", body: JSON.stringify({ enabled }) });
      setConfirm(null);
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("profile.myLibrary.faces.failed"));
    } finally {
      setBusy(false);
    }
  };

  const open = (which: "on" | "off") => { setError(""); setConfirm(which); };

  return (
    <section className="my-library-convert" aria-labelledby="my-library-faces-heading">
      <h3 id="my-library-faces-heading">{t("profile.myLibrary.faces.heading")}</h3>
      {/* Already on stays switchable off even if the admin withdrew "allow" since: the
          server cleared it then, so this only shows while the page is stale. */}
      {faces.enabled ? (
        <>
          <p className="opds-intro">{t("profile.myLibrary.faces.introOn")}</p>
          <Button variant="secondary" compact onClick={() => open("off")}>
            <ScanFace size={15} aria-hidden="true" />
            {t("profile.myLibrary.faces.turnOff")}
          </Button>
        </>
      ) : faces.allowed ? (
        <>
          <p className="opds-intro">{t("profile.myLibrary.faces.introOff")}</p>
          <Button variant="secondary" compact onClick={() => open("on")}>
            <ScanFace size={15} aria-hidden="true" />
            {t("profile.myLibrary.faces.turnOn")}
          </Button>
        </>
      ) : (
        <p className="opds-intro">{t("profile.myLibrary.faces.notAllowed")}</p>
      )}

      {confirm === "on" && (
        <ConfirmDialog
          title={t("profile.myLibrary.faces.onConfirmTitle", { name })}
          confirmLabel={t("profile.myLibrary.faces.onConfirmLabel")}
          busyLabel={t("profile.myLibrary.faces.turningOn")}
          busy={busy}
          error={error}
          onConfirm={() => void change(true)}
          onCancel={() => setConfirm(null)}
        >
          {t("profile.myLibrary.faces.onConfirmBody")}
        </ConfirmDialog>
      )}
      {confirm === "off" && (
        <ConfirmDialog
          title={t("profile.myLibrary.faces.offConfirmTitle", { name })}
          confirmLabel={t("profile.myLibrary.faces.offConfirmLabel")}
          busyLabel={t("profile.myLibrary.faces.turningOff")}
          danger
          busy={busy}
          error={error}
          onConfirm={() => void change(false)}
          onCancel={() => setConfirm(null)}
        >
          {t("profile.myLibrary.faces.offConfirmBody")}
        </ConfirmDialog>
      )}
    </section>
  );
}
