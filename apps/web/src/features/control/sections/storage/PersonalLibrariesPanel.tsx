import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { BookOpen, FolderOpen, Gauge, ScanFace, Users } from "lucide-react";
import { api } from "../../../../api";
import { controlHref, libraryManageHref, memberHref, queryParam, replaceQuery } from "../../../../router";
import { Button } from "../../../../shared/Button";
import { ConfirmDialog } from "../../../../shared/ConfirmDialog";
import { formatDate } from "../../../../shared/dates";
import { ActionRow, CheckRow, CommandRow, FieldRow, GroupedList, InfoRow, NavRow, ToggleRow } from "../../../../shared/GroupedList";
import { Field } from "../../../../shared/Field";
import { MessageBox } from "../../../../shared/MessageBox";
import { Modal } from "../../../../shared/Modal";
import { SelectField } from "../../../../shared/SelectField";
import { formatBytes } from "../../../../shared/utils";
import type { StorageRoot } from "../../types";

interface PersonalSettings {
  enabled: boolean;
  storageRootId: string | null;
  folder: string;
  sizeLimitGB: number | null;
  /** Owners may turn face recognition on (docs/personal-faces-plan.md, decision 2). */
  faces?: boolean;
}

interface PersonalLibraryRow {
  id: string;
  name: string;
  ownerId: string;
  ownerName: string;
  orphanedAt: string | null;
  adoptedAt: string | null;
  /** Paused by an admin from the member's page. */
  pausedAt: string | null;
  createdAt: string;
  sizeBytes: number;
  /** Phones backing up into it — a count only. */
  phones: number;
}

interface AdminView {
  settings: PersonalSettings;
  parentFolder: string | null;
  libraries: PersonalLibraryRow[];
  /** Personal libraries with faces on: what withdrawing "allow" clears. */
  facesOn: number;
}

interface GalleryLibraryOption { id: string; name: string; role: string | null; personal: unknown; canManageLibrary?: boolean }

type Pending = { kind: "delete"; library: PersonalLibraryRow };

const BACKSLASH = String.fromCharCode(92);

/** The size limits offered as one tap; anything else is typed under them. */
const LIMIT_CHOICES = [25, 50, 100, 250];

// Applications › Gallery › Device Sync › Personal libraries (docs/photo-sync-plan.md,
// phase 1, decision 4 and open questions 6–8): whether members may have a private
// library of their own, where they are made and how big they may grow — and
// the libraries there are, as whose they are and their size. Never what is in them:
// an admin cannot open someone else's personal library. Who has one is not a setting
// here (owner, 2026-12-10): an admin turns each member's on, or pauses it, from their
// page under User Management; each library's row leads there.
//
// Laid out like a phone's Settings (shared/GroupedList), as Device Sync is: a switch,
// ticked choices, and each change saved the moment it is made — no Save button. The
// two typed values (the folder, a size limit not on the list) save when you leave the
// field or press Enter.
//
// Device Sync shows it in two places (owner, 2026-11-16): the settings in its main
// column (`part="settings"`) and the libraries in its right column
// (`part="libraries"`); `part="all"` is the whole panel on a page of its own.
// Making a library someone's, or handing a removed member's to someone, is done on
// that member's page too (owner, 2026-12-10: one place); a removed member's library
// is listed here only to be deleted.
export function PersonalLibrariesPanel({ storageRoots, part = "all", onChanged }: {
  storageRoots: StorageRoot[];
  part?: "all" | "settings" | "libraries";
  /** After a change is saved — so a page's counts can be read again. */
  onChanged?: () => void;
}) {
  const showSettings = part === "all" || part === "settings";
  const showList = part !== "settings";
  const standalone = part === "all";
  const { t } = useTranslation(["common", "controlAdmin"]);
  const [view, setView] = useState<AdminView | null>(null);
  const [galleries, setGalleries] = useState<GalleryLibraryOption[]>([]);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const savedTimer = useRef<number | undefined>(undefined);
  const [folderText, setFolderText] = useState("");
  const [limitText, setLimitText] = useState("");

  const [whereOpen, setWhereOpen] = useState(false);
  const [limitOpen, setLimitOpen] = useState(false);
  const [whereRoot, setWhereRoot] = useState("");
  const [pending, setPending] = useState<Pending | null>(null);
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [acting, setActing] = useState(false);
  const [actionError, setActionError] = useState("");

  const apply = useCallback((next: AdminView) => {
    setView(next);
    setFolderText(next.settings.folder);
    const limit = next.settings.sizeLimitGB;
    setLimitText(limit != null && !LIMIT_CHOICES.includes(limit) ? String(limit) : "");
  }, []);

  const load = useCallback(async () => {
    try {
      apply(await api<AdminView>("/api/storage/personal-libraries"));
      setGalleries((await api<{ libraries: GalleryLibraryOption[] }>("/api/library/gallery-libraries?manage=1")).libraries);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("controlAdmin:personalLibraries.loadFailed"));
    }
  }, [apply, t]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => () => window.clearTimeout(savedTimer.current), []);

  // Storage's Personal libraries row links here with ?personal=where: the window
  // that says where they are made opens at once, the one thing the link is for.
  const askedWhere = useRef(false);
  useEffect(() => {
    if (!view || !showSettings || askedWhere.current || queryParam("personal") !== "where") return;
    askedWhere.current = true;
    replaceQuery("personal", null);
    setError("");
    setWhereRoot(view.settings.storageRootId ?? storageRoots[0]?.id ?? "");
    setFolderText(view.settings.folder);
    setWhereOpen(true);
    document.getElementById("personal-libraries")?.scrollIntoView({ block: "start" });
  }, [view, showSettings, storageRoots]);

  if (!view) {
    return error ? <MessageBox tone="error" title={t("controlAdmin:personalLibraries.errorTitle")}>{error}</MessageBox> : null;
  }
  const settings = view.settings;

  /** One change, applied at once and saved; put back if the save fails. */
  const save = async (patch: Partial<PersonalSettings>): Promise<boolean> => {
    const before = view;
    const next = { ...settings, ...patch };
    setView({ ...view, settings: next });
    setSaving(true);
    setError("");
    try {
      apply(await api<AdminView>("/api/storage/personal-libraries/settings", { method: "PUT", body: JSON.stringify(next) }));
      setSaved(true);
      window.clearTimeout(savedTimer.current);
      savedTimer.current = window.setTimeout(() => setSaved(false), 1800);
      onChanged?.();
      return true;
    } catch (err) {
      apply(before);
      setError(err instanceof Error ? err.message : t("controlAdmin:personalLibraries.saveFailed"));
      return false;
    } finally {
      setSaving(false);
    }
  };

  const currentRoot = storageRoots.find((root) => root.id === settings.storageRootId) ?? null;
  // The folder the dialog would make, spelled the way the location is (Windows or not).
  const chosenRoot = storageRoots.find((root) => root.id === whereRoot) ?? null;
  const sep = chosenRoot?.path.includes(BACKSLASH) ? BACKSLASH : "/";
  const previewPath = chosenRoot && folderText.trim()
    ? [chosenRoot.path.replace(/[\\/]+$/, ""), ...folderText.trim().split(/[\\/]+/).filter(Boolean)].join(sep)
    : null;
  const saveCustomLimit = () => {
    const text = limitText.trim();
    if (text === "") return;
    const limit = Number(text.replace(",", "."));
    if (!Number.isFinite(limit) || limit <= 0) {
      setError(t("controlAdmin:personalLibraries.badLimit"));
      return;
    }
    if (limit !== settings.sizeLimitGB) void save({ sizeLimitGB: limit });
  };

  async function confirmPending() {
    if (!pending) return;
    setActing(true);
    setActionError("");
    try {
      await api(`/api/library/gallery-libraries/${encodeURIComponent(pending.library.id)}`, { method: "DELETE" });
      apply(await api<AdminView>("/api/storage/personal-libraries"));
      setPending(null);
      onChanged?.();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : t("controlAdmin:personalLibraries.actionFailed"));
    } finally {
      setActing(false);
    }
  }

  const customLimit = settings.sizeLimitGB != null && !LIMIT_CHOICES.includes(settings.sizeLimitGB);
  const inUse = view.libraries.filter((library) => !library.orphanedAt);
  const ownerless = view.libraries.filter((library) => library.orphanedAt);
  const totals = view.libraries.length > 0
    ? t("controlAdmin:personalLibraries.totals", {
      libraries: t("controlAdmin:personalLibraries.librariesCount", { count: view.libraries.length }),
      size: formatBytes(view.libraries.reduce((sum, library) => sum + library.sizeBytes, 0)),
      phones: t("controlAdmin:personalLibraries.phonesCount", { count: view.libraries.reduce((sum, library) => sum + library.phones, 0) })
    })
    : undefined;

  return (
    <div id={showSettings ? "personal-libraries" : undefined} className="device-sync">
      {standalone && (
        <>
          <div className="device-sync-title">
            <h1>{t("controlAdmin:personalLibraries.title")}</h1>
            {saved && <span className="app-status-pill is-ready">{t("controlAdmin:personalLibraries.saved")}</span>}
          </div>
          <p className="muted">{t("controlAdmin:personalLibraries.description")}</p>
        </>
      )}
      {error && <MessageBox tone="error" title={t("controlAdmin:personalLibraries.saveFailed")}>{error}</MessageBox>}

      {/* The switch, then — while it is on — the two things it needs, each ONE row
          saying what it is set to, with Change (a standard compact button) opening a
          dialog: where they are made (a location and a folder name, the path shown
          before saving) and the size limit. Who has one: each member's page. */}
      {showSettings && (
      <GroupedList
        title={standalone ? undefined : t("controlAdmin:personalLibraries.title")}
        note={settings.enabled ? t("controlAdmin:personalLibraries.whereNote") : t("controlAdmin:personalLibraries.offNote")}
      >
        {/* Off with no location: it can't go on yet, and the location row under it says why. */}
        <ToggleRow
          label={t("controlAdmin:personalLibraries.enabled")}
          checked={settings.enabled}
          disabled={saving || (!settings.enabled && !view.parentFolder)}
          onChange={(enabled) => void save({ enabled })}
        />
        {/* Where they are made: a row of its own, on or off, chosen apart from the switch. */}
        <CommandRow
          icon={<FolderOpen size={17} />}
          iconTone={view.parentFolder ? undefined : "warn"}
          label={view.parentFolder ? t("controlAdmin:personalLibraries.locationLabel") : t("controlAdmin:personalLibraries.noLocation")}
          sub={view.parentFolder
            ? <><code>{view.parentFolder}</code>{currentRoot && <> · {t("controlAdmin:personalLibraries.whereInside", { root: currentRoot.name })}</>}</>
            : t("controlAdmin:personalLibraries.noLocationSub")}
          value={view.parentFolder ? t("controlAdmin:personalLibraries.change") : t("controlAdmin:personalLibraries.chooseLocation")}
          disabled={saving}
          onClick={() => { setError(""); setWhereRoot(settings.storageRootId ?? storageRoots[0]?.id ?? ""); setFolderText(settings.folder); setWhereOpen(true); }}
        />
        {settings.enabled && (
          <>
            <NavRow
              icon={<Users size={17} />}
              label={t("controlAdmin:personalLibraries.perMember")}
              sub={t("controlAdmin:personalLibraries.perMemberSub")}
              href={controlHref("users")}
            />
            {/* Owners may use face recognition; withdrawing it clears every library that
                had it on, so that is asked first, with how many. */}
            <ToggleRow
              icon={<ScanFace size={17} />}
              label={t("controlAdmin:personalLibraries.facesRow")}
              sub={t("controlAdmin:personalLibraries.facesRowSub")}
              checked={settings.faces === true}
              disabled={saving}
              onChange={(faces) => {
                if (!faces && view.facesOn > 0) { setError(""); setWithdrawOpen(true); return; }
                void save({ faces });
              }}
            />
            <CommandRow
              icon={<Gauge size={17} />}
              label={t("controlAdmin:personalLibraries.limitTitle")}
              sub={settings.sizeLimitGB == null
                ? t("controlAdmin:personalLibraries.limitPlaceholder")
                : t("controlAdmin:personalLibraries.limitEach", { size: settings.sizeLimitGB })}
              value={t("controlAdmin:personalLibraries.change")}
              disabled={saving}
              onClick={() => setLimitOpen(true)}
            />
          </>
        )}
      </GroupedList>
      )}

      {showList && (
      <>
      <GroupedList
        title={standalone ? t("controlAdmin:personalLibraries.listTitle") : t("controlAdmin:personalLibraries.title")}
        note={standalone ? [totals, t("controlAdmin:personalLibraries.listNote")].filter(Boolean).join(" · ") : t("controlAdmin:personalLibraries.listNoteShort")}
      >
        {view.libraries.length === 0 && <InfoRow icon={<BookOpen size={17} />} label={t("controlAdmin:personalLibraries.none")} />}
        {inUse.map((library) => {
          const paused = library.pausedAt ? `${t("controlAdmin:personalLibraries.paused")} · ` : "";
          const row = {
            icon: <BookOpen size={17} />,
            iconTone: library.pausedAt ? "muted" as const : undefined,
            label: standalone ? t("controlAdmin:personalLibraries.whose", { name: library.ownerName }) : library.ownerName,
            sub: paused + (standalone
              ? (library.adoptedAt ? t("controlAdmin:personalLibraries.adoptedOn", { date: formatDate(library.adoptedAt) }) : t("controlAdmin:personalLibraries.phonesCount", { count: library.phones }))
              : `${formatBytes(library.sizeBytes)} · ${t("controlAdmin:personalLibraries.phonesCount", { count: library.phones })}`),
            value: standalone ? formatBytes(library.sizeBytes) : undefined
          };
          // Only a library the server says you may manage — your own — opens its
          // Manage page; someone else's is private even to an admin, so its row leads
          // to its owner's page, where it is turned on or paused.
          const canOpen = galleries.find((gallery) => gallery.id === library.id)?.canManageLibrary === true;
          return <NavRow key={library.id} {...row} href={canOpen ? libraryManageHref(library.id) : memberHref(library.ownerId)} />;
        })}
      </GroupedList>

      {ownerless.map((library) => (
        <GroupedList key={library.id} title={t("controlAdmin:personalLibraries.ownerlessTitle")} note={t("controlAdmin:personalLibraries.ownerlessNote")}>
          <InfoRow
            icon={<BookOpen size={17} />}
            iconTone="warn"
            label={t("controlAdmin:personalLibraries.whose", { name: library.ownerName })}
            sub={t("controlAdmin:personalLibraries.orphanedOn", { date: formatDate(library.orphanedAt ?? library.createdAt) })}
            value={formatBytes(library.sizeBytes)}
          />
          <ActionRow tone="danger" label={t("controlAdmin:personalLibraries.deleteRow")} onClick={() => { setActionError(""); setPending({ kind: "delete", library }); }} />
        </GroupedList>
      ))}
      </>
      )}

      {limitOpen && (
        <Modal title={t("controlAdmin:personalLibraries.limitDialogTitle")} onClose={() => { saveCustomLimit(); setLimitOpen(false); }}>
          {/* A tap saves; another limit saves when you leave the field or press Enter. */}
          <GroupedList note={t("controlAdmin:personalLibraries.limitNote")}>
            <CheckRow label={t("controlAdmin:personalLibraries.limitPlaceholder")} checked={settings.sizeLimitGB == null} disabled={saving} onSelect={() => { setLimitText(""); void save({ sizeLimitGB: null }); }} />
            {LIMIT_CHOICES.map((limit) => (
              <CheckRow
                key={limit}
                label={t("controlAdmin:personalLibraries.limitEach", { size: limit })}
                checked={settings.sizeLimitGB === limit}
                disabled={saving}
                onSelect={() => { setLimitText(""); void save({ sizeLimitGB: limit }); }}
              />
            ))}
            <FieldRow>
              <label className={`grouped-field${customLimit ? " is-chosen" : ""}`}>
                <span>{t("controlAdmin:personalLibraries.limitOther")}</span>
                <input
                  inputMode="decimal"
                  value={limitText}
                  placeholder={t("controlAdmin:personalLibraries.limitOtherPlaceholder")}
                  onChange={(event) => setLimitText(event.target.value)}
                  onBlur={saveCustomLimit}
                  onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); saveCustomLimit(); } }}
                />
              </label>
            </FieldRow>
          </GroupedList>
          {error && <MessageBox tone="error" title={t("controlAdmin:personalLibraries.saveFailed")}>{error}</MessageBox>}
          <div className="modal-actions">
            <Button variant="primary" onClick={() => { saveCustomLimit(); setLimitOpen(false); }}>{t("controlAdmin:personalLibraries.done")}</Button>
          </div>
        </Modal>
      )}

      {whereOpen && (
        <Modal
          title={t("controlAdmin:personalLibraries.whereDialogTitle")}
          busy={saving}
          onClose={() => setWhereOpen(false)}
          onSubmit={(event) => {
            event.preventDefault();
            if (!whereRoot || !folderText.trim()) return;
            void save({ storageRootId: whereRoot, folder: folderText.trim() })
              .then((ok) => { if (ok) setWhereOpen(false); });
          }}
        >
          <p>{t("controlAdmin:personalLibraries.whereIntro")}</p>
          {storageRoots.length === 0
            ? <MessageBox tone="warning" title={t("controlAdmin:personalLibraries.noRoot")}>{t("controlAdmin:personalLibraries.noRootBody")}</MessageBox>
            : (
              <>
                <SelectField
                  label={t("controlAdmin:personalLibraries.root")}
                  value={whereRoot}
                  options={storageRoots.map((root) => ({ value: root.id, label: `${root.name} — ${root.path}` }))}
                  onChange={setWhereRoot}
                />
                <Field label={t("controlAdmin:personalLibraries.folder")} value={folderText} onChange={setFolderText} />
                {previewPath && <p className="muted">{t("controlAdmin:personalLibraries.preview", { path: previewPath })}</p>}
                {view.libraries.length > 0 && <p className="muted">{t("controlAdmin:personalLibraries.existingStay", { count: view.libraries.length })}</p>}
              </>
            )}
          {error && <MessageBox tone="error" title={t("controlAdmin:personalLibraries.saveFailed")}>{error}</MessageBox>}
          <div className="modal-actions">
            <Button variant="secondary" onClick={() => setWhereOpen(false)} disabled={saving} autoFocus>{t("common.cancel")}</Button>
            <Button variant="primary" type="submit" disabled={saving || !whereRoot || !folderText.trim()}>
              {saving ? t("controlAdmin:personalLibraries.saving") : t("controlAdmin:personalLibraries.saveWhere")}
            </Button>
          </div>
        </Modal>
      )}

      {pending?.kind === "delete" && (
        <ConfirmDialog
          title={t("controlAdmin:personalLibraries.confirmDeleteTitle", { name: pending.library.ownerName })}
          confirmLabel={t("controlAdmin:personalLibraries.confirmDelete")}
          busyLabel={t("controlAdmin:personalLibraries.deleting")}
          busy={acting}
          danger
          error={actionError}
          onConfirm={() => void confirmPending()}
          onCancel={() => setPending(null)}
        >
          <p>{t("controlAdmin:personalLibraries.confirmDeleteBody", { size: formatBytes(pending.library.sizeBytes) })}</p>
        </ConfirmDialog>
      )}

      {withdrawOpen && (
        <ConfirmDialog
          title={t("controlAdmin:personalLibraries.withdrawTitle")}
          confirmLabel={t("controlAdmin:personalLibraries.withdrawLabel")}
          busyLabel={t("controlAdmin:personalLibraries.withdrawing")}
          busy={saving}
          danger
          error={error}
          onConfirm={() => void save({ faces: false }).then((ok) => { if (ok) setWithdrawOpen(false); })}
          onCancel={() => setWithdrawOpen(false)}
        >
          <p>{t("controlAdmin:personalLibraries.withdrawBody", { count: view.facesOn })}</p>
        </ConfirmDialog>
      )}
    </div>
  );
}
