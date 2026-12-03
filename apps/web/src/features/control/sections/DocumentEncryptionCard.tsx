import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Copy, KeyRound, Lock, LockOpen, RefreshCcwDot, RotateCcwKey, ServerCog, ShieldCheck } from "lucide-react";
import { api } from "../../../api";
import { Button } from "../../../shared/Button";
import { ConfirmDialog } from "../../../shared/ConfirmDialog";
import { Field } from "../../../shared/Field";
import { GroupedList, InfoRow, NavRow } from "../../../shared/GroupedList";
import { MessageBox } from "../../../shared/MessageBox";
import { Modal } from "../../../shared/Modal";
import { formatDateTime } from "../../../shared/dates";
import { forgetLibraryCounts } from "../../../app/OrbitLibraries";
import { applicationsChanged } from "../applications";
import "../../../styles/documents.css";

export interface EncryptionStatus {
  state: "off" | "locked" | "unlocked";
  mode: "passphrase" | "remembered";
  setUpAt: string | null;
  unlockedAt: string | null;
  passphraseChangedAt: string | null;
  recoveryKeyMadeAt: string | null;
  /** When the documents key itself was last replaced; null if never. */
  keyRotatedAt?: string | null;
  /** Milliseconds the last passphrase took to check on this server. */
  passphraseCheckMs?: number | null;
  /** Whether this request comes from the home network, where changes are allowed. */
  here: boolean;
  /** Whether the server can protect a passphrase at all. */
  available: boolean;
  /** Unencrypted traces of documents left in the main database's file by an
   *  earlier version, and the backups made before they were moved out. */
  residue?: { since: string; backups: string[] } | null;
  /** Encrypted libraries whose folder's own copy of the keys is out of date. */
  keyFilesBehind?: string[];
  passphraseMin: number;
}

const URL = "/api/library/manage/document-encryption";
type Dialog = "setup" | "unlock" | "lock" | "passphrase" | "recovery" | "mode" | "cleanup" | "rotate" | null;

// Documents › Settings › Encryption (docs/documents-plan.md, phase E1): the key
// that stands over every encrypted library, and the lock. Set it up with a
// passphrase; the recovery key is shown once. After a restart documents are
// locked until an administrator unlocks them here, unless the server was told
// to remember. Each row opens a small window; nothing is saved until it is asked.
export function DocumentEncryptionCard() {
  const { t } = useTranslation(["common", "control"]);
  const [status, setStatus] = useState<EncryptionStatus | null>(null);
  const [error, setError] = useState("");
  const [dialog, setDialog] = useState<Dialog>(null);
  const [busy, setBusy] = useState(false);
  const [dialogError, setDialogError] = useState("");
  const [passphrase, setPassphrase] = useState("");
  const [again, setAgain] = useState("");
  const [next, setNext] = useState("");
  const [recoveryInput, setRecoveryInput] = useState("");
  const [useRecovery, setUseRecovery] = useState(false);
  /** A recovery key the server has just made: shown once, then gone. */
  const [recoveryKey, setRecoveryKey] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let live = true;
    api<EncryptionStatus>(URL)
      .then((answer) => { if (live) setStatus(answer); })
      .catch((err) => { if (live) setError(err instanceof Error ? err.message : t("control:documentEncryption.loadFailed")); });
    return () => { live = false; };
  }, [t]);

  const open = useCallback((which: Dialog) => {
    setPassphrase(""); setAgain(""); setNext(""); setRecoveryInput(""); setUseRecovery(false); setDialogError("");
    setDialog(which);
  }, []);
  const close = () => { if (!busy) open(null); };

  const run = async (work: () => Promise<EncryptionStatus & { recoveryKey?: string }>) => {
    setBusy(true);
    setDialogError("");
    try {
      const { recoveryKey: made, ...answer } = await work();
      setStatus(answer);
      forgetLibraryCounts();
      // The workspace's status bar shows the libraries' size, which cannot be
      // counted while locked: fetch it again now that the state has changed.
      applicationsChanged();
      setPassphrase(""); setAgain(""); setNext(""); setRecoveryInput("");
      setDialog(null);
      if (made) { setCopied(false); setRecoveryKey(made); }
    } catch (err) {
      setDialogError(err instanceof Error ? err.message : t("common:errors.unableToSave"));
    } finally {
      setBusy(false);
    }
  };
  const post = (path: string, body?: unknown, method = "POST") =>
    api<EncryptionStatus & { recoveryKey?: string }>(`${URL}${path}`, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const secret = () => (useRecovery ? { recoveryKey: recoveryInput.trim() } : { passphrase });

  const min = status?.passphraseMin ?? 12;
  const mismatch = again !== "" && again !== (dialog === "passphrase" ? next : passphrase);
  const away = status !== null && !status.here;
  const stateLabel = !status ? "—" : t(`control:documentEncryption.state.${status.state}`);

  return (
    <>
      <MessageBox tone="warning" title={t("control:documentEncryption.experimentalTitle")}>{t("control:documentEncryption.experimental")}</MessageBox>
      {error && <MessageBox tone="error" title={t("control:documentEncryption.loadFailedTitle")}>{error}</MessageBox>}
      {status?.state === "locked" && (
        <MessageBox tone="warning" title={t("control:documentEncryption.lockedTitle")}>{t("control:documentEncryption.lockedBody")}</MessageBox>
      )}
      {status?.residue && (
        <MessageBox
          tone="warning"
          title={t("control:documentEncryption.residueTitle")}
          action={<Button variant="secondary" compact disabled={away} onClick={() => open("cleanup")}>{t("control:documentEncryption.cleanUp")}</Button>}
        >
          {t("control:documentEncryption.residueBody")}
          {status.residue.backups.length > 0 && ` ${t("control:documentEncryption.residueBackups", { count: status.residue.backups.length, names: status.residue.backups.join(", ") })}`}
        </MessageBox>
      )}
      {status?.keyFilesBehind && status.keyFilesBehind.length > 0 && (
        <MessageBox
          tone="warning"
          title={t("control:documentEncryption.keyFilesTitle")}
          action={<Button variant="secondary" compact disabled={away || busy} onClick={() => void run(() => post("/key-files"))}>{t("control:documentEncryption.keyFilesRetry")}</Button>}
        >
          {t("control:documentEncryption.keyFilesBody", { count: status.keyFilesBehind.length, names: status.keyFilesBehind.join(", ") })}
        </MessageBox>
      )}
      {status && !status.available && (
        <MessageBox tone="warning" title={t("control:documentEncryption.unavailableTitle")}>{t("control:documentEncryption.unavailableBody")}</MessageBox>
      )}

      <GroupedList
        id="document-encryption"
        title={t("control:documentEncryption.title")}
        note={away ? t("control:documentEncryption.awayNote") : t("control:documentEncryption.note")}
      >
        <InfoRow
          icon={status?.state === "unlocked" ? <LockOpen size={17} /> : status?.state === "locked" ? <Lock size={17} /> : <ShieldCheck size={17} />}
          label={t("control:documentEncryption.statusLabel")}
          sub={status?.state === "unlocked" && status.unlockedAt ? t("control:documentEncryption.unlockedSince", { when: formatDateTime(status.unlockedAt) })
            : status?.state === "off" ? t("control:documentEncryption.offSub") : undefined}
          value={stateLabel}
          valueTone={status?.state === "locked" ? "warn" : undefined}
        />
        {status?.state === "off" && (
          <NavRow icon={<KeyRound size={17} />} label={t("control:documentEncryption.setUp")} sub={t("control:documentEncryption.setUpSub")}
            disabled={away || !status.available} onClick={() => open("setup")} />
        )}
        {status?.state === "locked" && (
          <NavRow icon={<LockOpen size={17} />} label={t("control:documentEncryption.unlock")} sub={t("control:documentEncryption.unlockSub")}
            disabled={away} onClick={() => open("unlock")} />
        )}
        {status?.state === "unlocked" && (
          <NavRow icon={<Lock size={17} />} label={t("control:documentEncryption.lockNow")} sub={t("control:documentEncryption.lockNowSub")} onClick={() => open("lock")} />
        )}
        {status && status.state !== "off" && (
          <>
            <NavRow
              icon={<ServerCog size={17} />}
              label={t("control:documentEncryption.modeLabel")}
              sub={t(`control:documentEncryption.modeSub.${status.mode}`)}
              value={t(`control:documentEncryption.mode.${status.mode}`)}
              disabled={away || (status.state === "locked" && status.mode === "passphrase")}
              onClick={() => open("mode")}
            />
            <NavRow icon={<KeyRound size={17} />} label={t("control:documentEncryption.changePassphrase")}
              sub={[
                status.passphraseChangedAt ? t("control:documentEncryption.changedOn", { when: formatDateTime(status.passphraseChangedAt) }) : "",
                // The cost of a guess, on the machine that would have to make it.
                status.passphraseCheckMs != null ? t("control:documentEncryption.checkTakes", { seconds: (status.passphraseCheckMs / 1000).toFixed(1) }) : ""
              ].filter(Boolean).join(" · ") || undefined}
              disabled={away} onClick={() => open("passphrase")} />
            <NavRow icon={<RotateCcwKey size={17} />} label={t("control:documentEncryption.newRecoveryKey")}
              sub={status.recoveryKeyMadeAt ? t("control:documentEncryption.madeOn", { when: formatDateTime(status.recoveryKeyMadeAt) }) : undefined}
              disabled={away || status.state !== "unlocked"} onClick={() => open("recovery")} />
            <NavRow icon={<RefreshCcwDot size={17} />} label={t("control:documentEncryption.rotate")}
              sub={status.keyRotatedAt ? t("control:documentEncryption.rotatedOn", { when: formatDateTime(status.keyRotatedAt) }) : t("control:documentEncryption.rotateSub")}
              disabled={away || status.state !== "unlocked"} onClick={() => open("rotate")} />
          </>
        )}
      </GroupedList>

      {dialog === "setup" && (
        <Modal variant="card" title={t("control:documentEncryption.setUpTitle")} busy={busy} onClose={close}
          onSubmit={(event) => { event.preventDefault(); void run(() => post("/setup", { passphrase })); }}>
          <p className="muted">{t("control:documentEncryption.setUpIntro")}</p>
          <Field label={t("control:documentEncryption.passphrase")} type="password" autoComplete="new-password" value={passphrase} onChange={setPassphrase} minLength={min} disabled={busy} />
          <Field label={t("control:documentEncryption.passphraseAgain")} type="password" autoComplete="new-password" value={again} onChange={setAgain} disabled={busy} />
          <p className="muted">{t("control:documentEncryption.passphraseHelp", { count: min })}</p>
          {mismatch && <MessageBox tone="warning" title={t("control:documentEncryption.mismatch")}>{t("control:documentEncryption.mismatchBody")}</MessageBox>}
          {dialogError && <MessageBox tone="error" title={t("control:documentEncryption.setUpFailed")}>{dialogError}</MessageBox>}
          <div className="modal-actions">
            <Button variant="secondary" disabled={busy} onClick={close}>{t("common:common.cancel")}</Button>
            <Button variant="primary" type="submit" disabled={busy || passphrase.length < min || passphrase !== again}>
              {busy ? t("control:documentEncryption.settingUp") : t("control:documentEncryption.setUp")}
            </Button>
          </div>
        </Modal>
      )}

      {dialog === "unlock" && (
        <Modal variant="card" title={t("control:documentEncryption.unlockTitle")} busy={busy} onClose={close}
          onSubmit={(event) => { event.preventDefault(); void run(() => post("/unlock", secret())); }}>
          {useRecovery
            ? <Field label={t("control:documentEncryption.recoveryKey")} value={recoveryInput} onChange={setRecoveryInput} autoComplete="off" disabled={busy} />
            : <Field label={t("control:documentEncryption.passphrase")} type="password" autoComplete="current-password" value={passphrase} onChange={setPassphrase} disabled={busy} />}
          {dialogError && <MessageBox tone="error" title={t("control:documentEncryption.unlockFailed")}>{dialogError}</MessageBox>}
          <div className="modal-actions">
            <Button variant="text" disabled={busy} onClick={() => { setUseRecovery(!useRecovery); setDialogError(""); }}>
              {useRecovery ? t("control:documentEncryption.usePassphrase") : t("control:documentEncryption.useRecoveryKey")}
            </Button>
            <Button variant="secondary" disabled={busy} onClick={close}>{t("common:common.cancel")}</Button>
            <Button variant="primary" type="submit" disabled={busy || (useRecovery ? recoveryInput.trim() === "" : passphrase === "")}>
              {busy ? t("control:documentEncryption.unlocking") : t("control:documentEncryption.unlockVerb")}
            </Button>
          </div>
        </Modal>
      )}

      {dialog === "lock" && (
        <ConfirmDialog
          title={t("control:documentEncryption.lockTitle")}
          confirmLabel={t("control:documentEncryption.lockVerb")}
          busyLabel={t("control:documentEncryption.locking")}
          busy={busy}
          error={dialogError}
          onConfirm={() => void run(() => post("/lock"))}
          onCancel={close}
        >
          {t("control:documentEncryption.lockBody")}
        </ConfirmDialog>
      )}

      {dialog === "passphrase" && (
        <Modal variant="card" title={t("control:documentEncryption.changePassphrase")} busy={busy} onClose={close}
          onSubmit={(event) => {
            event.preventDefault();
            void run(() => post("/passphrase", useRecovery ? { recoveryKey: recoveryInput.trim(), next } : { current: passphrase, next }, "PUT"));
          }}>
          {useRecovery
            ? <Field label={t("control:documentEncryption.recoveryKey")} value={recoveryInput} onChange={setRecoveryInput} autoComplete="off" disabled={busy} />
            : <Field label={t("control:documentEncryption.currentPassphrase")} type="password" autoComplete="current-password" value={passphrase} onChange={setPassphrase} disabled={busy} />}
          <Field label={t("control:documentEncryption.newPassphrase")} type="password" autoComplete="new-password" value={next} onChange={setNext} minLength={min} disabled={busy} />
          <Field label={t("control:documentEncryption.passphraseAgain")} type="password" autoComplete="new-password" value={again} onChange={setAgain} disabled={busy} />
          <p className="muted">{t("control:documentEncryption.changeHelp")}</p>
          {mismatch && <MessageBox tone="warning" title={t("control:documentEncryption.mismatch")}>{t("control:documentEncryption.mismatchBody")}</MessageBox>}
          {dialogError && <MessageBox tone="error" title={t("common:errors.unableToSave")}>{dialogError}</MessageBox>}
          <div className="modal-actions">
            <Button variant="text" disabled={busy} onClick={() => { setUseRecovery(!useRecovery); setDialogError(""); }}>
              {useRecovery ? t("control:documentEncryption.usePassphrase") : t("control:documentEncryption.forgot")}
            </Button>
            <Button variant="secondary" disabled={busy} onClick={close}>{t("common:common.cancel")}</Button>
            <Button variant="primary" type="submit"
              disabled={busy || next.length < min || next !== again || (useRecovery ? recoveryInput.trim() === "" : passphrase === "")}>
              {busy ? t("control:documentEncryption.saving") : t("control:documentEncryption.save")}
            </Button>
          </div>
        </Modal>
      )}

      {dialog === "rotate" && (
        <Modal variant="card" title={t("control:documentEncryption.rotateTitle")} busy={busy} onClose={close}
          onSubmit={(event) => { event.preventDefault(); void run(() => post("/rotate", { passphrase })); }}>
          <p className="muted">{t("control:documentEncryption.rotateBody")}</p>
          <Field label={t("control:documentEncryption.passphrase")} type="password" autoComplete="current-password" value={passphrase} onChange={setPassphrase} disabled={busy} />
          <p className="muted">{t("control:documentEncryption.rotateLimit")}</p>
          {dialogError && <MessageBox tone="error" title={t("control:documentEncryption.rotateFailed")}>{dialogError}</MessageBox>}
          <div className="modal-actions">
            <Button variant="secondary" disabled={busy} onClick={close}>{t("common:common.cancel")}</Button>
            <Button variant="primary" type="submit" disabled={busy || passphrase === ""}>
              {busy ? t("control:documentEncryption.rotating") : t("control:documentEncryption.rotateConfirm")}
            </Button>
          </div>
        </Modal>
      )}

      {dialog === "recovery" && (
        <ConfirmDialog
          title={t("control:documentEncryption.newRecoveryTitle")}
          confirmLabel={t("control:documentEncryption.newRecoveryConfirm")}
          busyLabel={t("control:documentEncryption.making")}
          busy={busy}
          error={dialogError}
          onConfirm={() => void run(() => post("/recovery-key"))}
          onCancel={close}
        >
          {t("control:documentEncryption.newRecoveryBody")}
        </ConfirmDialog>
      )}

      {dialog === "cleanup" && (
        <ConfirmDialog
          title={t("control:documentEncryption.cleanUpTitle")}
          confirmLabel={t("control:documentEncryption.cleanUp")}
          busyLabel={t("control:documentEncryption.cleaningUp")}
          busy={busy}
          error={dialogError}
          onConfirm={() => void run(() => post("/cleanup"))}
          onCancel={close}
        >
          {t("control:documentEncryption.cleanUpBody")}
        </ConfirmDialog>
      )}

      {dialog === "mode" && status && (
        <ConfirmDialog
          title={status.mode === "passphrase" ? t("control:documentEncryption.rememberTitle") : t("control:documentEncryption.forgetTitle")}
          confirmLabel={status.mode === "passphrase" ? t("control:documentEncryption.rememberConfirm") : t("control:documentEncryption.forgetConfirm")}
          busyLabel={t("control:documentEncryption.saving")}
          danger={status.mode === "passphrase"}
          busy={busy}
          error={dialogError}
          onConfirm={() => void run(() => post("/mode", { mode: status.mode === "passphrase" ? "remembered" : "passphrase" }, "PUT"))}
          onCancel={close}
        >
          {status.mode === "passphrase" ? t("control:documentEncryption.rememberBody") : t("control:documentEncryption.forgetBody")}
        </ConfirmDialog>
      )}

      {recoveryKey && (
        <Modal variant="card" title={t("control:documentEncryption.recoveryShownTitle")} onClose={() => setRecoveryKey(null)}>
          <p>{t("control:documentEncryption.recoveryShownBody")}</p>
          <code className="document-recovery-key" aria-label={t("control:documentEncryption.recoveryKey")}>{recoveryKey}</code>
          <MessageBox tone="warning" title={t("control:documentEncryption.recoveryShownOnce")}>{t("control:documentEncryption.recoveryShownWhere")}</MessageBox>
          <div className="modal-actions">
            <Button variant="secondary" onClick={() => { void navigator.clipboard?.writeText(recoveryKey).then(() => setCopied(true)); }}>
              <Copy size={15} aria-hidden="true" />
              <span>{copied ? t("control:documentEncryption.copied") : t("control:documentEncryption.copy")}</span>
            </Button>
            <Button variant="primary" onClick={() => setRecoveryKey(null)}>{t("control:documentEncryption.savedIt")}</Button>
          </div>
        </Modal>
      )}
    </>
  );
}
