import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { FileText, Lock, Shapes, ShieldAlert, Smartphone, Tag, Trash2, Unlock } from "lucide-react";
import { Modal } from "../../shared/Modal";
import { Button } from "../../shared/Button";
import { Field } from "../../shared/Field";
import { MessageBox } from "../../shared/MessageBox";
import { ConfirmDialog } from "../../shared/ConfirmDialog";
import { SegmentedControl } from "../../shared/SegmentedControl";
import { formatBytes } from "../../shared/utils";
import { navigate } from "../../router";
import { MAX_PIN_ATTEMPTS, PIN_LENGTH, canSeal, choosePin, hasPin, unlockWithPin, unlockedKey, validPin } from "../../offline/document-pin";
import {
  deleteCopies, followKey, getStoredCopy, listFollows, listStoredCopies, viewCopies,
  type DocumentCopy, type DocumentGroup, type StoredDocumentCopy, type StoredDocumentFollow
} from "../../offline/document-store";
import "../../styles/kept-documents.css";
import {
  defaultKeepUntil, deleteAllCopies, deleteSealedCopies, followGroup, keepDocument, keepMany, localToday, stopFollowing, syncFollow, syncFollows,
  type KeepStage
} from "../../offline/documents";

// Documents kept on this device (docs/offline-documents-plan.md): the PIN that
// seals an encrypted library's copies, the window that keeps one, the list of
// what is kept, and the line a kept document's page shows.

export const KEPT_HREF = "/documents/on-this-device";
export const keptHref = (id: string) => `${KEPT_HREF}/${encodeURIComponent(id)}`;

/** A date as the person reads it. */
function readableDate(date: string, language: string): string {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(year, month - 1, day).toLocaleDateString(language, { day: "numeric", month: "short", year: "numeric" });
}

// ── The PIN ──────────────────────────────────────────────────────────────────

/** Asks for the PIN, or has one chosen when there is none yet. Gives the key. */
export function PinDialog({ onKey, onClose, onWiped }: {
  onKey: (key: CryptoKey) => void;
  onClose: () => void;
  /** Too many wrong PINs deleted the sealed copies. */
  onWiped?: () => void;
}) {
  const { t } = useTranslation();
  const [mode, setMode] = useState<"choose" | "enter" | null>(null);
  const [pin, setPin] = useState("");
  const [repeat, setRepeat] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    void hasPin().then((exists) => setMode(exists ? "enter" : "choose"));
  }, []);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    if (!validPin(pin)) { setError(t("documents.offline.pin.invalid", PIN_LENGTH)); return; }
    if (mode === "choose" && pin !== repeat) { setError(t("documents.offline.pin.mismatch")); return; }
    setBusy(true);
    try {
      if (mode === "choose") {
        onKey(await choosePin(pin));
        return;
      }
      const result = await unlockWithPin(pin, deleteSealedCopies);
      if ("key" in result) { onKey(result.key); return; }
      if ("wiped" in result) { onWiped?.(); setError(t("documents.offline.pin.wiped")); setMode("choose"); }
      else setError(t("documents.offline.pin.wrong", { count: result.wrong }));
      setPin("");
    } catch {
      setError(t("documents.offline.pin.failed"));
    } finally {
      setBusy(false);
    }
  };

  if (!mode) return null;
  return (
    <Modal
      variant="card"
      icon={<Lock size={18} />}
      title={t(mode === "choose" ? "documents.offline.pin.chooseTitle" : "documents.offline.pin.enterTitle")}
      busy={busy}
      onClose={onClose}
      onSubmit={(event) => void submit(event)}
    >
      <p className="muted">{mode === "choose" ? t("documents.offline.pin.chooseBody") : t("documents.offline.pin.enterBody", { count: MAX_PIN_ATTEMPTS })}</p>
      <Field label={t("documents.offline.pin.pin", PIN_LENGTH)} type="password" inputMode="numeric" autoComplete="off" value={pin} onChange={(value) => setPin(value.replace(/\D/g, ""))} disabled={busy} />
      {mode === "choose" && (
        <Field label={t("documents.offline.pin.repeat")} type="password" inputMode="numeric" autoComplete="off" value={repeat} onChange={(value) => setRepeat(value.replace(/\D/g, ""))} disabled={busy} />
      )}
      {error && <MessageBox tone="error" title={t("documents.offline.pin.problemTitle")}>{error}</MessageBox>}
      <div className="modal-actions">
        <Button variant="secondary" disabled={busy} onClick={onClose}>{t("common.cancel")}</Button>
        <Button variant="primary" type="submit" disabled={busy || pin === ""}>
          {busy
            ? t(mode === "choose" ? "documents.offline.pin.choosing" : "documents.offline.pin.unlocking")
            : t(mode === "choose" ? "documents.offline.pin.choose" : "documents.offline.pin.unlock")}
        </Button>
      </div>
    </Modal>
  );
}

// ── Keeping one ──────────────────────────────────────────────────────────────

export interface KeepableDocument {
  id: string;
  title: string;
  expiresOn: string | null;
  encrypted?: boolean;
  sensitive?: { kind: string }[];
}

/** "Keep offline": until when, then the PIN for a sealed copy, then the saving. */
export function KeepOfflineDialog({ doc, onClose, onKept }: {
  doc: KeepableDocument;
  onClose: () => void;
  onKept: (copy: StoredDocumentCopy) => void;
}) {
  const { t, i18n } = useTranslation();
  const sealed = doc.encrypted === true;
  const [until, setUntil] = useState<"date" | "removed">("date");
  const [date, setDate] = useState(() => defaultKeepUntil(doc.expiresOn));
  const [askPin, setAskPin] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ stage: KeepStage; done: number; of: number } | null>(null);
  const [error, setError] = useState("");
  const kind = doc.sensitive?.[0]?.kind;

  const save = async (key: CryptoKey | null) => {
    setBusy(true);
    setError("");
    try {
      const copy = await keepDocument(doc.id, until === "removed" ? null : date, key, (stage, done, of) => setProgress({ stage, done, of }));
      onKept(copy);
    } catch (err) {
      setError(err instanceof Error && err.message !== "locked" ? err.message : t("documents.offline.failed"));
      setBusy(false);
      setProgress(null);
    }
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (until === "date" && (date === "" || date < localToday())) { setError(t("documents.offline.pastDate")); return; }
    if (!sealed) { void save(null); return; }
    const key = unlockedKey();
    if (key) void save(key);
    else setAskPin(true);
  };

  if (askPin) {
    return <PinDialog onClose={() => setAskPin(false)} onKey={(key) => { setAskPin(false); void save(key); }} />;
  }

  const busyLabel = !progress || progress.stage === "file"
    ? t("documents.offline.savingFile")
    : t("documents.offline.savingPages", { done: progress.done, of: progress.of });

  return (
    <Modal variant="card" icon={<Smartphone size={18} />} title={t("documents.offline.keepTitle", { title: doc.title })} busy={busy} onClose={onClose} onSubmit={submit}>
      <p className="muted">{t(sealed ? "documents.offline.keepSealedBody" : "documents.offline.keepBody")}</p>
      {sealed && !canSeal() ? (
        <MessageBox tone="warning" title={t("documents.offline.needsHttpsTitle")}>{t("documents.offline.needsHttps")}</MessageBox>
      ) : (
        <>
          <SegmentedControl
            label={t("documents.offline.until")}
            value={until}
            onChange={setUntil}
            disabled={busy}
            options={[{ value: "date", label: t("documents.offline.untilDate") }, { value: "removed", label: t("documents.offline.untilRemoved") }]}
          />
          {until === "date" && <Field label={t("documents.offline.untilField")} type="date" min={undefined} value={date} onChange={setDate} disabled={busy} />}
          {kind && !sealed && (
            <MessageBox tone="warning" title={t("documents.offline.sensitiveTitle")}>
              {t("documents.offline.sensitiveBody", { kind: t(`documents.sensitive.kind.${kind}` as "documents.sensitive.kind.identity") })}
            </MessageBox>
          )}
          {until === "date" && date !== "" && <p className="muted">{t("documents.offline.goneOn", { date: readableDate(date, i18n.language) })}</p>}
        </>
      )}
      {error && <MessageBox tone="error" title={t("documents.offline.failedTitle")}>{error}</MessageBox>}
      <div className="modal-actions">
        <Button variant="secondary" disabled={busy} onClick={onClose}>{t("common.cancel")}</Button>
        <Button variant="primary" type="submit" disabled={busy || (sealed && !canSeal())}>
          <Smartphone size={15} aria-hidden="true" />
          <span>{busy ? busyLabel : t("documents.offline.keepConfirm")}</span>
        </Button>
      </div>
    </Modal>
  );
}

// ── Keeping several: a category, a tag, a selection (O3) ─────────────────────

export type KeepTarget =
  | { group: DocumentGroup; name: string }
  | { docs: { id: string; encrypted?: boolean }[] };

/** What a keep of several did, said in one line afterwards. */
export interface KeptSummary { saved: number; waiting: number; failed: number; following: boolean }

/** "Keep offline" for a category or tag (kept up to date with home from then on)
 *  or a selection (each kept on its own): until when, then the saving; a PIN is
 *  asked for only when something in it comes from an encrypted library. */
export function KeepManyDialog({ target, onClose, onDone }: {
  target: KeepTarget;
  onClose: () => void;
  onDone: (summary: KeptSummary) => void;
}) {
  const { t, i18n } = useTranslation();
  const following = "group" in target;
  const [until, setUntil] = useState<"date" | "removed">("date");
  const [date, setDate] = useState(() => defaultKeepUntil(null));
  const [askPin, setAskPin] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ done: number; of: number } | null>(null);
  const [error, setError] = useState("");
  const [first, setFirst] = useState<{ saved: number; failed: number; waiting: { id: string; encrypted?: boolean }[] } | null>(null);
  const keepUntil = until === "removed" ? null : date;

  /** Runs the keep; with a key the second time, for what waited for it. */
  const run = async (key: CryptoKey | null) => {
    setBusy(true);
    setError("");
    const onProgress = (done: number, of: number) => setProgress({ done, of });
    try {
      let saved: number, failed: number, waiting: { id: string; encrypted?: boolean }[];
      if ("group" in target) {
        // The second time, with the PIN, only what waited for it is saved.
        const kept = first && key ? (await listFollows()).find((follow) => follow.key === followKey(target.group)) : undefined;
        const result = kept
          ? await syncFollow(kept, key, onProgress)
          : await followGroup(target.group, target.name, keepUntil, key, onProgress);
        if ("away" in result && result.away) throw new Error(t("documents.offline.many.away"));
        saved = result.saved; failed = result.failed;
        waiting = Array.from({ length: result.waiting }, () => ({ id: "", encrypted: true }));
      } else {
        const result = await keepMany(first && key ? first.waiting : target.docs, keepUntil, key, onProgress);
        ({ saved, failed, waiting } = result);
      }
      const total = { saved: saved + (first?.saved ?? 0), failed: failed + (first?.failed ?? 0), waiting };
      if (waiting.length > 0 && !key && canSeal()) {
        setFirst(total);
        setBusy(false);
        setProgress(null);
        setAskPin(true);
        return;
      }
      onDone({ saved: total.saved, failed: total.failed, waiting: waiting.length, following });
    } catch (err) {
      setError(err instanceof Error && err.message !== "locked" ? err.message : t("documents.offline.failed"));
      setBusy(false);
      setProgress(null);
    }
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (until === "date" && (date === "" || date < localToday())) { setError(t("documents.offline.pastDate")); return; }
    void run(unlockedKey());
  };

  if (askPin) {
    return (
      <PinDialog
        onClose={() => { setAskPin(false); onDone({ saved: first?.saved ?? 0, failed: first?.failed ?? 0, waiting: first?.waiting.length ?? 0, following }); }}
        onKey={(key) => { setAskPin(false); void run(key); }}
      />
    );
  }

  const title = "group" in target
    ? t("documents.offline.keepTitle", { title: target.name })
    : t("documents.offline.many.title", { count: target.docs.length });
  return (
    <Modal variant="card" icon={<Smartphone size={18} />} title={title} busy={busy} onClose={onClose} onSubmit={submit}>
      <p className="muted">{t(following ? "documents.offline.many.followBody" : "documents.offline.many.body")}</p>
      <SegmentedControl
        label={t("documents.offline.until")}
        value={until}
        onChange={setUntil}
        disabled={busy}
        options={[{ value: "date", label: t("documents.offline.untilDate") }, { value: "removed", label: t("documents.offline.untilRemoved") }]}
      />
      {until === "date" && <Field label={t("documents.offline.untilField")} type="date" value={date} onChange={setDate} disabled={busy} />}
      {until === "date" && date !== "" && <p className="muted">{t(following ? "documents.offline.many.followGoneOn" : "documents.offline.many.goneOn", { date: readableDate(date, i18n.language) })}</p>}
      {error && <MessageBox tone="error" title={t("documents.offline.failedTitle")}>{error}</MessageBox>}
      <div className="modal-actions">
        <Button variant="secondary" disabled={busy} onClick={onClose}>{t("common.cancel")}</Button>
        <Button variant="primary" type="submit" disabled={busy}>
          <Smartphone size={15} aria-hidden="true" />
          <span>{busy
            ? (progress && progress.of > 0 ? t("documents.offline.many.saving", { done: Math.min(progress.done + 1, progress.of), of: progress.of }) : t("documents.offline.many.asking"))
            : t("documents.offline.keepConfirm")}</span>
        </Button>
      </div>
    </Modal>
  );
}

/** The line a keep of several leaves behind, for the page's notice. */
export function KeptSummaryLine({ summary }: { summary: KeptSummary }) {
  const { t } = useTranslation();
  const parts: string[] = [t(summary.following ? "documents.offline.many.followSaved" : "documents.offline.many.saved", { count: summary.saved })];
  if (summary.waiting > 0) parts.push(t("documents.offline.many.waiting", { count: summary.waiting }));
  if (summary.failed > 0) parts.push(t("documents.offline.many.failed", { count: summary.failed }));
  return <>{parts.join(" ")}</>;
}

// ── A kept document's page at home ───────────────────────────────────────────

/** The line under a document's title while a copy of it is kept here, and the
 *  keep window when "Keep offline" is chosen from its menu. */
export function KeptOfflineNotice({ doc, keeping, onKeepingDone }: {
  doc: KeepableDocument;
  keeping: boolean;
  onKeepingDone: () => void;
}) {
  const { t, i18n } = useTranslation();
  const [copy, setCopy] = useState<StoredDocumentCopy | null>(null);
  const [removing, setRemoving] = useState(false);

  useEffect(() => {
    let live = true;
    void getStoredCopy(doc.id).then((found) => { if (live) setCopy(found); });
    return () => { live = false; };
  }, [doc.id]);

  const remove = async () => {
    setRemoving(true);
    await deleteCopies([doc.id]).catch(() => undefined);
    setCopy(null);
    setRemoving(false);
  };

  return (
    <>
      {copy && (
        <MessageBox
          tone="info"
          title={copy.keepUntil
            ? t("documents.offline.keptTitle", { date: readableDate(copy.keepUntil, i18n.language) })
            : t("documents.offline.keptForever")}
          action={(
            <>
              <Button variant="secondary" compact onClick={() => navigate(keptHref(doc.id))}>{t("documents.offline.open")}</Button>
              <Button variant="secondary" compact disabled={removing} onClick={() => void remove()}>
                {removing ? t("documents.offline.removing") : t("documents.offline.remove")}
              </Button>
            </>
          )}
        >
          {t("documents.offline.keptBody")}{copy.changed ? ` ${t("documents.offline.changed")}` : ""}
        </MessageBox>
      )}
      {keeping && <KeepOfflineDialog doc={doc} onClose={onKeepingDone} onKept={(kept) => { setCopy(kept); onKeepingDone(); }} />}
    </>
  );
}

// ── What is kept ─────────────────────────────────────────────────────────────

/** The copies on this device, readable once the PIN is given for sealed ones,
 *  and the categories and tags kept here. */
export function useKeptDocuments() {
  const [copies, setCopies] = useState<DocumentCopy[] | null>(null);
  const [follows, setFollows] = useState<StoredDocumentFollow[]>([]);
  const refresh = useCallback(async () => {
    const [stored, kept] = await Promise.all([listStoredCopies(), listFollows()]);
    setCopies(await viewCopies(stored, unlockedKey()));
    setFollows(kept);
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);
  return { copies, follows, refresh };
}

/** The list of kept documents: Downloads' Documents group, and On this device. */
export function KeptDocumentsList({ heading, onCount }: {
  /** Drawn above the list when there is anything (Downloads' section title). */
  heading?: string;
  onCount?: (count: number, bytes: number) => void;
}) {
  const { t, i18n } = useTranslation();
  const { copies, follows, refresh } = useKeptDocuments();
  const [askPin, setAskPin] = useState(false);
  const [confirmAll, setConfirmAll] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (copies) onCount?.(copies.length, copies.reduce((sum, copy) => sum + copy.bytes, 0));
  }, [copies, onCount]);

  if (!copies || (copies.length === 0 && follows.length === 0)) return null;
  const waiting = follows.reduce((sum, follow) => sum + follow.waiting, 0);
  const locked = copies.some((copy) => copy.sealed && !copy.view) || waiting > 0;
  const followName = new Map(follows.map((follow) => [follow.key, follow.name]));

  const stop = async (key: string) => {
    await stopFollowing(key).catch(() => undefined);
    await refresh();
  };

  // The PIN given: sealed copies open, and what kept categories wait for is saved.
  const unlocked = (key: CryptoKey) => {
    setAskPin(false);
    void refresh();
    if (waiting > 0) {
      setSaving(true);
      void syncFollows(key).catch(() => undefined).finally(() => { setSaving(false); void refresh(); });
    }
  };

  const remove = async (id: string) => {
    await deleteCopies([id]).catch(() => undefined);
    await refresh();
  };

  return (
    <section className="kept-documents" aria-label={heading ?? t("documents.offline.onDevice")}>
      {heading && <h2 className="downloads-section-title">{heading}</h2>}
      <div className="kept-documents-tools">
        {saving && <span className="muted">{t("documents.offline.many.asking")}</span>}
        {locked && !saving && (
          <Button variant="secondary" compact onClick={() => setAskPin(true)}>
            <Unlock size={15} aria-hidden="true" /> {t("documents.offline.list.unlock")}
          </Button>
        )}
        <Button variant="secondary" compact onClick={() => setConfirmAll(true)}>{t("documents.offline.list.removeAll")}</Button>
      </div>
      {follows.length > 0 && (
        <ul className="kept-documents-list" aria-label={t("documents.offline.list.groups")}>
          {follows.map((follow) => {
            const count = copies.filter((copy) => copy.follow === follow.key).length;
            const facts = [
              t("category" in follow.group ? "documents.offline.list.category" : "documents.offline.list.tag"),
              follow.keepUntil ? t("documents.offline.list.until", { date: readableDate(follow.keepUntil, i18n.language) }) : t("documents.offline.list.untilRemoved"),
              t("documents.offline.list.groupCount", { count }),
              ...(follow.waiting > 0 ? [t("documents.offline.list.groupWaiting", { count: follow.waiting })] : []),
              ...(follow.more ? [t("documents.offline.list.groupMore")] : [])
            ];
            return (
              <li key={follow.key} className="kept-documents-row is-group">
                <span className="kept-documents-open">
                  {"category" in follow.group ? <Shapes size={18} aria-hidden="true" /> : <Tag size={18} aria-hidden="true" />}
                  <span>
                    <strong>{follow.name}</strong>
                    <small>{facts.join(" · ")}</small>
                  </span>
                </span>
                <Button variant="icon" danger aria-label={t("documents.offline.list.stopAria", { name: follow.name })} title={t("documents.offline.list.stop")} onClick={() => void stop(follow.key)}>
                  <Trash2 size={16} />
                </Button>
              </li>
            );
          })}
        </ul>
      )}
      <ul className="kept-documents-list">
        {copies.map((copy) => {
          const title = copy.view?.title ?? t("documents.offline.list.locked");
          const facts = [
            copy.keepUntil ? t("documents.offline.list.until", { date: readableDate(copy.keepUntil, i18n.language) }) : t("documents.offline.list.untilRemoved"),
            formatBytes(copy.bytes),
            ...(copy.follow && followName.has(copy.follow) ? [followName.get(copy.follow)!] : []),
            ...(copy.changed ? [t("documents.offline.list.changed")] : [])
          ];
          return (
            <li key={copy.id} className="kept-documents-row">
              <Button
                variant="bare"
                className="kept-documents-open"
                onClick={() => (copy.view ? navigate(keptHref(copy.id)) : setAskPin(true))}
              >
                {copy.sealed ? <Lock size={18} aria-hidden="true" /> : <FileText size={18} aria-hidden="true" />}
                <span>
                  <strong>{title}</strong>
                  <small>{facts.join(" · ")}</small>
                </span>
                {copy.view?.sensitive.length ? <ShieldAlert size={15} aria-hidden="true" className="kept-documents-sensitive" /> : null}
              </Button>
              <Button variant="icon" danger aria-label={t("documents.offline.list.removeAria", { title })} title={t("documents.offline.remove")} onClick={() => void remove(copy.id)}>
                <Trash2 size={16} />
              </Button>
            </li>
          );
        })}
      </ul>
      {askPin && <PinDialog onClose={() => setAskPin(false)} onKey={unlocked} onWiped={() => void refresh()} />}
      {confirmAll && (
        <ConfirmDialog
          title={t("documents.offline.list.removeAllTitle")}
          confirmLabel={t("documents.offline.list.removeAllConfirm")}
          busyLabel={t("documents.offline.removing")}
          danger
          busy={busy}
          onCancel={() => setConfirmAll(false)}
          onConfirm={() => {
            setBusy(true);
            void deleteAllCopies().catch(() => undefined).finally(() => {
              setBusy(false);
              setConfirmAll(false);
              void refresh();
            });
          }}
        >
          {t("documents.offline.list.removeAllBody")}
        </ConfirmDialog>
      )}
    </section>
  );
}
