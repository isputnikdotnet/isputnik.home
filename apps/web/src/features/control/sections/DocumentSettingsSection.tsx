import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { FolderInput, Inbox, ScanLine, Users } from "lucide-react";
import { TO_FILE_HREF } from "../../documents/types";
import { api } from "../../../api";
import { AccessControl } from "../../../shared/AccessControl";
import { AccessDialog } from "../../../shared/AccessDialog";
import { Button } from "../../../shared/Button";
import { ConfirmDialog } from "../../../shared/ConfirmDialog";
import { Field } from "../../../shared/Field";
import { GroupedList, InfoRow, NavRow } from "../../../shared/GroupedList";
import { MessageBox } from "../../../shared/MessageBox";
import { Modal } from "../../../shared/Modal";
import { ControlSectionHead } from "../ControlSectionHead";
import { DocumentEncryptionCard } from "./DocumentEncryptionCard";
import { DocumentOcrConnectionCard } from "./DocumentOcrConnectionCard";
import { DocumentLifecycleCard } from "./DocumentLifecycleCard";

interface TraySettings {
  path: string | null;
  reachable: boolean;
  waiting: number;
  filers: { subjectType: "user" | "group"; subjectId: string; name: string; email: string | null; missing: boolean }[];
  candidates: { users: { id: string; name: string }[]; groups: { id: string; name: string }[] };
}

const URL = "/api/library/document-tray/settings";
const FILERS_URL = "/api/library/document-tray/filers";

// Documents › Settings: the scanner's folder and who files what arrives in it
// (docs/documents-plan.md, D3). One folder for the household; the papers in it
// wait on Documents › To file. Each row opens a small window; saved as changed.
export function DocumentSettingsSection() {
  const { t } = useTranslation(["common", "control"]);
  const [data, setData] = useState<TraySettings | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<"folder" | "filers" | "off" | null>(null);
  const [folder, setFolder] = useState("");
  const [dialogError, setDialogError] = useState("");

  const load = useCallback(() => {
    api<TraySettings>(URL)
      .then((answer) => { setData(answer); setError(""); })
      .catch((err) => setError(err instanceof Error ? err.message : t("control:documentSettings.loadFailed")));
  }, [t]);
  useEffect(load, [load]);

  const run = async (work: () => Promise<TraySettings>, done = true) => {
    setBusy(true);
    setDialogError("");
    try {
      setData(await work());
      if (done) setEditing(null);
    } catch (err) {
      setDialogError(err instanceof Error ? err.message : t("common:errors.unableToSave"));
    } finally {
      setBusy(false);
    }
  };

  const folderValue = !data ? "—"
    : data.path === null ? t("control:documentSettings.folderOff")
    : data.reachable ? t("control:documentSettings.folderReady")
    : t("control:documentSettings.folderMissing");

  return (
    <>
      <ControlSectionHead section="documentSettings" icon={<ScanLine size={30} />} iconClassName="gold" description={t("control:documentSettings.headDescription")} />
      {error && <MessageBox tone="error" title={t("control:documentSettings.loadFailedTitle")}>{error}</MessageBox>}
      {data && data.path !== null && !data.reachable && (
        <MessageBox tone="warning" title={t("control:documentSettings.folderMissing")}>{t("control:documentSettings.folderMissingBody")}</MessageBox>
      )}

      <DocumentEncryptionCard />
      <DocumentOcrConnectionCard />
      <DocumentLifecycleCard />

      <GroupedList id="document-tray" title={t("control:documentSettings.trayTitle")} note={t("control:documentSettings.trayNote")}>
        <NavRow
          icon={<FolderInput size={17} />}
          label={t("control:documentSettings.folderLabel")}
          sub={data?.path ?? t("control:documentSettings.folderSub")}
          value={folderValue}
          disabled={!data}
          onClick={() => { setFolder(data?.path ?? ""); setDialogError(""); setEditing("folder"); }}
        />
        {/* What waits there, one click from the tray itself (the folder row only sets the folder). */}
        {data?.path != null && data.reachable && (
          <NavRow
            icon={<Inbox size={17} />}
            label={t("control:documentSettings.trayLabel")}
            sub={t("control:documentSettings.traySub")}
            value={data.waiting > 0 ? t("control:documentSettings.waiting", { count: data.waiting }) : t("control:documentSettings.trayNone")}
            href={TO_FILE_HREF}
            summary
          />
        )}
        <NavRow
          icon={<Users size={17} />}
          label={t("control:documentSettings.filersLabel")}
          sub={t("control:documentSettings.filersSub")}
          value={!data ? "—"
            : data.filers.length === 0 ? t("control:documentSettings.filersValueNone")
            : t("control:documentSettings.filersValue", { count: data.filers.length })}
          disabled={!data}
          onClick={() => { setDialogError(""); setEditing("filers"); }}
        />
        <InfoRow label={t("control:documentSettings.whereLabel")} sub={t("control:documentSettings.whereSub")} />
      </GroupedList>

      {editing === "folder" && (
        <Modal
          variant="card"
          title={t("control:documentSettings.folderLabel")}
          busy={busy}
          onClose={() => setEditing(null)}
          onSubmit={(event) => { event.preventDefault(); void run(() => api<TraySettings>(URL, { method: "PUT", body: JSON.stringify({ path: folder.trim() }) })); }}
        >
          <Field label={t("control:documentSettings.folderField")} value={folder} onChange={setFolder} placeholder={t("control:documentSettings.folderPlaceholder")} />
          <p className="muted">{t("control:documentSettings.folderHelp")}</p>
          {dialogError && <MessageBox tone="error" title={t("common:errors.unableToSave")}>{dialogError}</MessageBox>}
          <div className="modal-actions">
            {data?.path !== null && (
              <Button variant="text" danger disabled={busy} onClick={() => setEditing("off")}>{t("control:documentSettings.turnOff")}</Button>
            )}
            <Button variant="secondary" disabled={busy} onClick={() => setEditing(null)}>{t("common:common.cancel")}</Button>
            <Button variant="primary" type="submit" disabled={busy || folder.trim() === ""}>
              {busy ? t("control:documentSettings.saving") : t("control:documentSettings.save")}
            </Button>
          </div>
        </Modal>
      )}

      {editing === "off" && (
        <ConfirmDialog
          title={t("control:documentSettings.offTitle")}
          confirmLabel={t("control:documentSettings.turnOff")}
          busyLabel={t("control:documentSettings.saving")}
          busy={busy}
          error={dialogError}
          onConfirm={() => void run(() => api<TraySettings>(URL, { method: "PUT", body: JSON.stringify({ path: null }) }))}
          onCancel={() => setEditing(null)}
        >
          {t("control:documentSettings.offBody")}
        </ConfirmDialog>
      )}

      {editing === "filers" && data && (
        <AccessDialog
          title={t("control:documentSettings.filersTitle")}
          intro={t("control:documentSettings.filersIntro")}
          error={dialogError}
          busy={busy}
          onClose={() => setEditing(null)}
        >
          {/* Naming someone opens the whole tray to them — say so where they are named. */}
          <MessageBox tone="warning" title={t("control:documentSettings.filersSeeAllTitle")}>
            {t("control:documentSettings.filersSeeAll")}
          </MessageBox>
          <AccessControl
            roles={[]}
            members={data.filers.map((filer) => ({
              subjectType: filer.subjectType,
              subjectId: filer.subjectId,
              name: filer.name,
              sub: filer.subjectType === "user" ? filer.email ?? undefined : undefined,
              role: "has",
              missing: filer.missing
            }))}
            candidates={data.candidates}
            busy={busy}
            showLegend={false}
            emptyHint={t("control:documentSettings.filersEmpty")}
            onGrant={(subjectType, subjectId) => run(() => api<TraySettings>(FILERS_URL, { method: "POST", body: JSON.stringify({ subjectType, subjectId }) }), false)}
            onRevoke={(subjectType, subjectId) => void run(() => api<TraySettings>(`${FILERS_URL}/${subjectType}/${encodeURIComponent(subjectId)}`, { method: "DELETE" }), false)}
          />
        </AccessDialog>
      )}
    </>
  );
}
