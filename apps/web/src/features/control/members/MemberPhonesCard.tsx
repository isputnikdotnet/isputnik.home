import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { BookOpen, Smartphone, Trash2 } from "lucide-react";
import { api } from "../../../api";
import { Button } from "../../../shared/Button";
import { ConfirmDialog } from "../../../shared/ConfirmDialog";
import { MessageBox } from "../../../shared/MessageBox";
import { Modal } from "../../../shared/Modal";
import { SelectField } from "../../../shared/SelectField";
import { formatBytes, formatManagedDate } from "../../../shared/utils";
import { CommandRow, GroupedList, NavRow, ToggleRow } from "../../../shared/GroupedList";
import { controlHref } from "../../../router";
import { backupHealthHref } from "../links";

/** Only problems about the phone or the server reach an admin (server: ADMIN_PROBLEMS). */
type AdminProblem = "not_listed" | "proxy" | "quota" | "disk_full" | "library_unavailable";

interface MemberPhone {
  id: string;
  label: string | null;
  createdAt: string;
  lastSeen: string | null;
  problem: { code: AdminProblem; detail: string | null; at: string; current?: boolean } | null;
  stale?: boolean;
  /** Photo Sync phase 6: libraries linked on their Phone backups tab. */
  links?: Array<{ libraryId: string; name: string; counts: boolean }>;
}

interface MemberPhonesView {
  library: { id: string; sizeBytes: number; paused: boolean; empty?: boolean } | null;
  /** Why a new library can't be turned on: personal libraries aren't set up. */
  cannotTurnOn: "off" | "no_folder" | null;
  usage?: { usedBytes: number; limitBytes: number; nearLimit: boolean; atLimit: boolean } | null;
  phones: MemberPhone[];
}

const daysSince = (iso: string) => Math.max(1, Math.floor((Date.now() - Date.parse(iso)) / 86_400_000));

// A member's page › Overview (docs/photo-sync-plan.md, phase 4): the switch for their
// personal library (owner, 2026-12-10: only an admin turns it on; off pauses it), its
// size and the phones that back up into it — name, added, last contact, and a
// problem only when it is about the phone or the server. Never what is in the
// library or what a phone sent: the library is theirs alone (decision 3).
export function MemberPhonesCard({ userId, name }: { userId: string; name: string }) {
  const { t } = useTranslation(["controlAdmin"]);
  const [view, setView] = useState<MemberPhonesView | null>(null);
  const [error, setError] = useState("");
  const [pending, setPending] = useState<MemberPhone | null>(null);
  const [revoking, setRevoking] = useState(false);
  const [revokeError, setRevokeError] = useState("");
  const [switching, setSwitching] = useState(false);
  const [switchError, setSwitchError] = useState("");
  const [askPause, setAskPause] = useState(false);
  const [useExisting, setUseExisting] = useState(false);

  const load = useCallback(async () => {
    try {
      setView(await api<MemberPhonesView>(`/api/photo-sync/members/${encodeURIComponent(userId)}`));
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : t("controlAdmin:member.phones.loadFailed"));
    }
  }, [t, userId]);
  useEffect(() => { void load(); }, [load]);

  const revoke = async () => {
    if (!pending) return;
    setRevoking(true);
    setRevokeError("");
    try {
      setView(await api<MemberPhonesView>(`/api/photo-sync/members/${encodeURIComponent(userId)}/phones/${encodeURIComponent(pending.id)}`, { method: "DELETE" }));
      setPending(null);
    } catch (err) {
      setRevokeError(err instanceof Error ? err.message : t("controlAdmin:member.phones.revokeFailed"));
    } finally {
      setRevoking(false);
    }
  };

  const turn = async (on: boolean) => {
    setSwitching(true);
    setSwitchError("");
    try {
      await api(`/api/storage/personal-libraries/members/${encodeURIComponent(userId)}`, { method: "PUT", body: JSON.stringify({ on }) });
      setAskPause(false);
      await load();
    } catch (err) {
      setSwitchError(err instanceof Error ? err.message : t("controlAdmin:member.phones.switchFailed"));
    } finally {
      setSwitching(false);
    }
  };

  const libraryOn = Boolean(view?.library && !view.library.paused);
  const librarySub = !view ? "" : view.library
    ? (view.library.paused
      ? t("controlAdmin:member.phones.pausedSub", { size: formatBytes(view.library.sizeBytes) })
      : t("controlAdmin:member.phones.onSub", { size: formatBytes(view.library.sizeBytes) }))
    : view.cannotTurnOn ? t("controlAdmin:member.phones.notSetUpSub") : t("controlAdmin:member.phones.offSub");
  const deviceSyncHref = controlHref("phoneSync");

  const phoneName = (phone: MemberPhone) => phone.label || t("controlAdmin:member.phones.unnamed");
  const problemText = (problem: NonNullable<MemberPhone["problem"]>) => {
    const words: Record<AdminProblem, string> = {
      not_listed: t("controlAdmin:member.phones.problem.not_listed", { detail: problem.detail ?? "" }),
      proxy: t("controlAdmin:member.phones.problem.proxy"),
      quota: t("controlAdmin:member.phones.problem.quota"),
      disk_full: t("controlAdmin:member.phones.problem.disk_full"),
      library_unavailable: t("controlAdmin:member.phones.problem.library_unavailable")
    };
    const key = problem.current === false ? "controlAdmin:member.phones.problemEarlier" : "controlAdmin:member.phones.problemAt";
    return t(key, { problem: words[problem.code], date: formatManagedDate(problem.at) });
  };

  return (
    <section className="member-card" aria-labelledby="member-phones-title">
      <h2 id="member-phones-title">
        <Smartphone size={17} aria-hidden="true" />
        {t("controlAdmin:member.phones.title")}
      </h2>
      <p className="access-muted">{t("controlAdmin:member.phones.hint")}</p>
      {error && <MessageBox tone="error" title={t("controlAdmin:member.phones.loadFailed")}>{error}</MessageBox>}
      {view === null && !error && <p className="access-muted">{t("controlAdmin:access.loading")}</p>}
      {view && (
        <>
          <GroupedList>
            <ToggleRow
              label={t("controlAdmin:member.phones.library")}
              sub={librarySub}
              checked={libraryOn}
              disabled={switching || (!view.library && view.cannotTurnOn != null)}
              onChange={(next) => {
                setSwitchError("");
                if (next) void turn(true);
                else setAskPause(true);
              }}
            />
            {!view.library && view.cannotTurnOn && <NavRow label={t("controlAdmin:member.phones.setUp")} href={deviceSyncHref} />}
            {/* Linking a library is done here too, and only here (owner, 2026-12-10) —
                also while theirs is empty, which it then replaces. */}
            {((!view.library && !view.cannotTurnOn) || view.library?.empty) && (
              <CommandRow
                icon={<BookOpen size={17} />}
                label={view.library ? t("controlAdmin:member.phones.useExistingInstead") : t("controlAdmin:member.phones.useExisting")}
                sub={view.library ? t("controlAdmin:member.phones.replacesEmpty") : t("controlAdmin:member.phones.useExistingSub")}
                value={t("controlAdmin:personalLibraries.choose")}
                disabled={switching}
                onClick={() => setUseExisting(true)}
              />
            )}
            {view.library && <NavRow label={t("controlAdmin:backupHealth.title")} href={backupHealthHref(userId)} />}
          </GroupedList>
          {switchError && <MessageBox tone="error" title={t("controlAdmin:member.phones.switchFailed")}>{switchError}</MessageBox>}
          {view.usage?.nearLimit && (
            <MessageBox tone="warning" title={t(view.usage.atLimit ? "controlAdmin:member.phones.atLimit" : "controlAdmin:member.phones.nearLimit")}>
              {t("controlAdmin:member.phones.limitBody", { used: formatBytes(view.usage.usedBytes), limit: formatBytes(view.usage.limitBytes) })}
            </MessageBox>
          )}
          {view.library && view.phones.length === 0 ? (
            <p className="access-muted">{t("controlAdmin:member.phones.noPhones")}</p>
          ) : view.phones.length > 0 && (
            <ul className="member-phones">
              {view.phones.map((phone) => (
                <li key={phone.id}>
                  <span className="member-phones-meta">
                    <strong>{phoneName(phone)}</strong>
                    <small className="access-muted">
                      {t("controlAdmin:member.phones.added", { date: formatManagedDate(phone.createdAt) })}
                      {" · "}
                      {phone.lastSeen
                        ? t("controlAdmin:member.phones.lastContact", { date: formatManagedDate(phone.lastSeen) })
                        : t("controlAdmin:member.phones.noContact")}
                    </small>
                    {phone.stale && (
                      <small className="member-phones-problem">
                        {t("controlAdmin:member.phones.stale", { count: daysSince(phone.lastSeen ?? phone.createdAt) })}
                      </small>
                    )}
                    {phone.problem && (
                      <small className={phone.problem.current === false ? "access-muted" : "member-phones-problem"}>{problemText(phone.problem)}</small>
                    )}
                    {phone.links?.map((link) => (
                      <small key={link.libraryId} className={link.counts ? "access-muted" : "member-phones-problem"}>
                        {t(link.counts ? "controlAdmin:phoneSyncPage.skipsLibrary" : "controlAdmin:phoneSyncPage.skipsLibraryNoAccess", { library: link.name })}
                      </small>
                    ))}
                  </span>
                  <Button
                    variant="icon"
                    danger
                    title={t("controlAdmin:member.phones.revoke")}
                    aria-label={t("controlAdmin:member.phones.revokeAria", { name: phoneName(phone) })}
                    onClick={() => { setRevokeError(""); setPending(phone); }}
                  >
                    <Trash2 size={16} />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {useExisting && (
        <UseExistingLibrary
          userId={userId}
          name={name}
          replacing={Boolean(view?.library)}
          onClose={() => setUseExisting(false)}
          onDone={() => { setUseExisting(false); void load(); }}
        />
      )}
      {askPause && (
        <ConfirmDialog
          title={t("controlAdmin:member.phones.pauseTitle", { member: name })}
          confirmLabel={t("controlAdmin:member.phones.pause")}
          busyLabel={t("controlAdmin:member.phones.pausing")}
          busy={switching}
          error={switchError}
          onConfirm={() => void turn(false)}
          onCancel={() => setAskPause(false)}
        >
          {t("controlAdmin:member.phones.pauseBody", { member: name })}
        </ConfirmDialog>
      )}
      {pending && (
        <ConfirmDialog
          title={t("controlAdmin:member.phones.revokeTitle", { name: phoneName(pending), member: name })}
          confirmLabel={t("controlAdmin:member.phones.revoke")}
          busyLabel={t("controlAdmin:member.phones.revoking")}
          danger
          busy={revoking}
          error={revokeError}
          onConfirm={() => void revoke()}
          onCancel={() => setPending(null)}
        >
          {t("controlAdmin:member.phones.revokeBody", { member: name })}
        </ConfirmDialog>
      )}
    </section>
  );
}

interface Candidate { value: string; label: string; name: string; kind: "gallery" | "ownerless"; id: string; from?: string }

/** Makes an existing library this member's personal one: a gallery library (photos
 *  imported from their phone, say) or the library of a member who was removed. Chosen
 *  in a window, then confirmed with what changes. */
function UseExistingLibrary({ userId, name, replacing, onClose, onDone }: {
  userId: string;
  name: string;
  /** They have an empty library, which the chosen one replaces. */
  replacing: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const { t } = useTranslation(["controlAdmin", "common"]);
  const [candidates, setCandidates] = useState<Candidate[] | null>(null);
  const [choice, setChoice] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let live = true;
    Promise.all([
      api<{ libraries: Array<{ id: string; name: string; role: string | null; personal: unknown }> }>("/api/library/gallery-libraries?manage=1"),
      api<{ libraries: Array<{ id: string; ownerName: string; orphanedAt: string | null }> }>("/api/storage/personal-libraries")
    ]).then(([galleries, personal]) => {
      if (!live) return;
      setCandidates([
        ...galleries.libraries.filter((library) => !library.role && !library.personal)
          .map((library) => ({ value: `g:${library.id}`, label: library.name, name: library.name, kind: "gallery" as const, id: library.id })),
        ...personal.libraries.filter((library) => library.orphanedAt)
          .map((library) => {
            const label = t("controlAdmin:member.phones.formerOwner", { name: library.ownerName });
            return { value: `o:${library.id}`, label, name: label, kind: "ownerless" as const, id: library.id, from: library.ownerName };
          })
      ]);
    }).catch((err) => { if (live) setError(err instanceof Error ? err.message : t("controlAdmin:member.phones.loadFailed")); });
    return () => { live = false; };
  }, [t]);

  const chosen = candidates?.find((candidate) => candidate.value === choice) ?? null;
  const apply = async () => {
    if (!chosen) return;
    setBusy(true);
    setError("");
    try {
      if (chosen.kind === "gallery") {
        await api("/api/storage/personal-libraries/adopt", { method: "POST", body: JSON.stringify({ libraryId: chosen.id, userId }) });
      } else {
        await api(`/api/storage/personal-libraries/${encodeURIComponent(chosen.id)}/hand-over`, { method: "POST", body: JSON.stringify({ userId }) });
      }
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("controlAdmin:personalLibraries.actionFailed"));
      setBusy(false);
    }
  };

  if (confirming && chosen) {
    return chosen.kind === "gallery" ? (
      <ConfirmDialog
        title={t("controlAdmin:personalLibraries.confirmAdoptTitle", { library: chosen.name, name })}
        confirmLabel={t("controlAdmin:personalLibraries.confirmAdopt")}
        busyLabel={t("controlAdmin:personalLibraries.adopting")}
        busy={busy}
        danger
        error={error}
        onConfirm={() => void apply()}
        onCancel={() => setConfirming(false)}
      >
        <p>{t("controlAdmin:personalLibraries.confirmAdoptBody", { name })}</p>
        <p>{t("controlAdmin:personalLibraries.confirmAdoptKept")}</p>
        {replacing && <p>{t("controlAdmin:member.phones.replacesEmptyBody", { member: name })}</p>}
      </ConfirmDialog>
    ) : (
      <ConfirmDialog
        title={t("controlAdmin:personalLibraries.confirmHandOverTitle", { from: chosen.from ?? "", name })}
        confirmLabel={t("controlAdmin:personalLibraries.confirmHandOver")}
        busyLabel={t("controlAdmin:personalLibraries.handingOver")}
        busy={busy}
        error={error}
        onConfirm={() => void apply()}
        onCancel={() => setConfirming(false)}
      >
        <p>{t("controlAdmin:personalLibraries.confirmHandOverBody", { name })}</p>
        {replacing && <p>{t("controlAdmin:member.phones.replacesEmptyBody", { member: name })}</p>}
      </ConfirmDialog>
    );
  }

  return (
    <Modal
      title={t("controlAdmin:member.phones.useExistingTitle", { member: name })}
      onClose={onClose}
      onSubmit={(event) => { event.preventDefault(); if (chosen) setConfirming(true); }}
    >
      <p className="muted">{t("controlAdmin:member.phones.useExistingIntro", { member: name })}</p>
      {replacing && <p className="muted">{t("controlAdmin:member.phones.replacesEmptyBody", { member: name })}</p>}
      {error && <MessageBox tone="error" title={t("controlAdmin:member.phones.loadFailed")}>{error}</MessageBox>}
      {candidates === null && !error && <p className="access-muted">{t("controlAdmin:access.loading")}</p>}
      {candidates && (
        <SelectField
          label={t("controlAdmin:personalLibraries.adoptLibrary")}
          value={choice}
          options={[
            { value: "", label: candidates.length ? t("controlAdmin:personalLibraries.choose") : t("controlAdmin:member.phones.noneToUse") },
            ...candidates.map((candidate) => ({ value: candidate.value, label: candidate.label }))
          ]}
          onChange={setChoice}
        />
      )}
      <div className="modal-actions">
        <Button variant="secondary" onClick={onClose}>{t("common:common.cancel")}</Button>
        <Button variant="primary" type="submit" disabled={!chosen}>{t("controlAdmin:personalLibraries.continue")}</Button>
      </div>
    </Modal>
  );
}
