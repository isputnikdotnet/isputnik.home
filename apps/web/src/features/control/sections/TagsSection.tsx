import { useState, useEffect, useCallback } from "react";
import { useTranslation } from "react-i18next";
import { Check, Pencil, Trash2, X, Eraser, Search, Plus, Tags as TagsIcon, Filter } from "lucide-react";
import { api } from "../../../api";
import { MessageBox } from "../../../shared/MessageBox";
import { ConfirmDialog } from "../../../shared/ConfirmDialog";
import { Modal } from "../../../shared/Modal";
import { Button } from "../../../shared/Button";
import { SelectMenu } from "../../../shared/SelectMenu";
import { ControlSectionHead } from "../ControlSectionHead";
import { currentFrom } from "../nav";

/** The applications a tag's uses are counted under (server: tag-manage-list.ts). */
const TAG_APPS = ["gallery", "ebooks", "audiobooks", "videos", "documents", "stories", "quotes", "familyTree", "other"] as const;
type TagApp = (typeof TAG_APPS)[number];
type UsedIn = "all" | "unused" | TagApp;

interface ManageTag {
  /** A tag only documents wear: "document:<key>". */
  id: string;
  name: string;
  /** Uses per application. Documents: only the libraries you may open, and none while locked. */
  uses: Record<TagApp, number>;
}

interface TagList {
  tags: ManageTag[];
  /** Documents are locked: their tags are not counted, and tags only they wear are not listed. */
  documentsLocked: boolean;
}

/** Every place the tag is used that this page can see. */
const usesOf = (tag: ManageTag) => TAG_APPS.reduce((sum, app) => sum + tag.uses[app], 0);

/** Opened from an application's workspace (?from=), the page starts on its tags. */
function initialUsedIn(): UsedIn {
  const from = currentFrom();
  return from && (TAG_APPS as readonly string[]).includes(from) ? (from as TagApp) : "all";
}

const TAG_PAGE_SIZE = 60;

export function TagsSection() {
  const { t } = useTranslation(["common", "controlAdmin"]);
  const [tags, setTags] = useState<ManageTag[]>([]);
  const [documentsLocked, setDocumentsLocked] = useState(false);
  const [usedIn, setUsedIn] = useState<UsedIn>(initialUsedIn);
  const [search, setSearch] = useState("");
  const [limit, setLimit] = useState(TAG_PAGE_SIZE);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValue, setEditValue] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<ManageTag | null>(null);
  const [pruning, setPruning] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [newTagName, setNewTagName] = useState("");
  const [creating, setCreating] = useState(false);

  const load = useCallback(async () => {
    const payload = await api<TagList>("/api/library/manage/tags");
    setTags(payload.tags);
    setDocumentsLocked(payload.documentsLocked);
  }, []);

  useEffect(() => {
    load().catch((err) => setError(err instanceof Error ? err.message : t("controlAdmin:tags.loadFailed")));
  }, [load, t]);

  const startEdit = (tag: ManageTag) => {
    setEditingId(tag.id);
    setEditValue(tag.name);
    setError("");
    setNotice("");
  };

  const saveEdit = async (tag: ManageTag) => {
    const next = editValue.trim();
    if (!next || next === tag.name) {
      setEditingId(null);
      return;
    }
    setBusyId(tag.id);
    setError("");
    try {
      const payload = await api<TagList & { merged: boolean }>(`/api/library/manage/tags/${encodeURIComponent(tag.id)}`, {
        method: "PATCH",
        body: JSON.stringify({ displayName: next })
      });
      setTags(payload.tags);
      setDocumentsLocked(payload.documentsLocked);
      setEditingId(null);
      setNotice(payload.merged ? t("controlAdmin:tags.mergedNotice", { name: next }) : "");
    } catch (err) {
      setError(err instanceof Error ? err.message : t("controlAdmin:tags.renameFailed"));
    } finally {
      setBusyId(null);
    }
  };

  const deleteTag = async () => {
    if (!pendingDelete) return;
    setBusyId(pendingDelete.id);
    setError("");
    try {
      await api(`/api/library/manage/tags/${encodeURIComponent(pendingDelete.id)}`, { method: "DELETE" });
      setPendingDelete(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("controlAdmin:tags.deleteFailed"));
    } finally {
      setBusyId(null);
    }
  };

  const pruneUnused = async () => {
    setPruning(true);
    setError("");
    setNotice("");
    try {
      const payload = await api<{ pruned: number; kept?: number }>("/api/library/manage/tags/prune", { method: "POST", body: "{}" });
      const done = payload.pruned > 0 ? t("controlAdmin:tags.prunedNotice", { count: payload.pruned }) : t("controlAdmin:tags.nonePruned");
      // Kept: in use somewhere these counts leave out (documents). Said as a
      // number only; the server never says which.
      setNotice(payload.kept ? `${done} ${t("controlAdmin:tags.keptInUse", { count: payload.kept })}` : done);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("controlAdmin:tags.pruneFailed"));
    } finally {
      setPruning(false);
    }
  };

  const createTag = async () => {
    const displayName = newTagName.trim();
    if (!displayName) return;

    setCreating(true);
    setError("");
    setNotice("");
    try {
      const payload = await api<TagList>("/api/library/manage/tags", {
        method: "POST",
        body: JSON.stringify({ displayName })
      });
      setTags(payload.tags);
      setDocumentsLocked(payload.documentsLocked);
      setNewTagName("");
      setCreateOpen(false);
      setNotice(t("controlAdmin:tags.createdNotice", { name: displayName }));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("controlAdmin:tags.createFailed"));
    } finally {
      setCreating(false);
    }
  };

  const term = search.trim().toLowerCase();
  const inUsedIn = (tag: ManageTag) =>
    usedIn === "all" ? true : usedIn === "unused" ? usesOf(tag) === 0 : tag.uses[usedIn] > 0;
  const visible = tags.filter((tag) => inUsedIn(tag) && (!term || tag.name.toLowerCase().includes(term)));
  // The menu offers the applications some tag is used in, and the one chosen.
  const appsInUse = TAG_APPS.filter((app) => app === usedIn || tags.some((tag) => tag.uses[app] > 0));
  const appLabel = (app: TagApp) => t(`controlAdmin:tags.apps.${app}`);
  const usedInOptions = [
    { value: "all" as UsedIn, label: t("controlAdmin:tags.usedInAll") },
    ...appsInUse.map((app) => ({ value: app as UsedIn, label: appLabel(app) })),
    { value: "unused" as UsedIn, label: t("controlAdmin:tags.usedInNone") }
  ];
  const countIn = (tag: ManageTag) => (usedIn === "all" || usedIn === "unused" ? usesOf(tag) : tag.uses[usedIn]);
  const paged = visible.slice(0, limit);
  const unusedCount = tags.filter((tag) => usesOf(tag) === 0).length;

  return (
    <>
      <ControlSectionHead section="tags" icon={<TagsIcon size={30} />} description={t("controlAdmin:tags.headDescription")}>
        <div className="row-actions">
          <Button variant="primary" onClick={() => { setError(""); setNotice(""); setCreateOpen(true); }}>
            <Plus size={18} aria-hidden="true" />
            <span>{t("controlAdmin:tags.newTag")}</span>
          </Button>
          <Button variant="secondary" compact onClick={pruneUnused} disabled={pruning || unusedCount === 0}>
            <Eraser size={15} aria-hidden="true" />
            {pruning ? t("controlAdmin:tags.removing") : unusedCount > 0 ? t("controlAdmin:tags.removeUnusedCount", { count: unusedCount }) : t("controlAdmin:tags.removeUnused")}
          </Button>
        </div>
      </ControlSectionHead>

      <p className="muted" style={{ marginTop: -6, marginBottom: 16, fontSize: "0.88rem", lineHeight: 1.45 }}>
        {t("controlAdmin:tags.intro")}
      </p>

      {error && <MessageBox tone="error" title={t("controlAdmin:tags.errorTitle")}>{error}</MessageBox>}
      {notice && <MessageBox tone="success" title={t("controlAdmin:tags.updatedTitle")}>{notice}</MessageBox>}

      {documentsLocked && (
        <MessageBox tone="info" title={t("controlAdmin:tags.documentsLockedTitle")}>{t("controlAdmin:tags.documentsLockedBody")}</MessageBox>
      )}

      <div className="audiobook-toolbar">
        <SelectMenu
          value={usedIn}
          options={usedInOptions}
          label={t("controlAdmin:tags.usedInLabel")}
          triggerIcon={<Filter size={15} aria-hidden="true" />}
          onChange={(value) => { setUsedIn(value); setLimit(TAG_PAGE_SIZE); }}
        />
        <label className="search-field">
          <Search size={17} aria-hidden="true" />
          <input
            type="search"
            value={search}
            onChange={(event) => { setSearch(event.target.value); setLimit(TAG_PAGE_SIZE); }}
            placeholder={t("controlAdmin:tags.searchPlaceholder")}
            aria-label={t("controlAdmin:tags.searchPlaceholder")}
          />
        </label>
        <span>{t("controlAdmin:tags.tagCount", { count: visible.length })}</span>
      </div>

      {tags.length === 0 ? (
        <p className="management-empty">{t("controlAdmin:tags.emptyList")}</p>
      ) : (
        <>
        <div className="datagrid-wrap">
          <table className="datagrid">
            <thead>
              <tr>
                <th>{t("controlAdmin:tags.thTag")}</th>
                <th>{t("controlAdmin:tags.thUsedIn")}</th>
                <th className="col-num">{usedIn === "all" || usedIn === "unused" ? t("controlAdmin:tags.thUses") : appLabel(usedIn)}</th>
                <th className="col-actions"></th>
              </tr>
            </thead>
            <tbody>
              {paged.map((tag) => (
                <tr key={tag.id}>
                  <td>
                    {editingId === tag.id ? (
                      <input
                        className="tag-edit-input"
                        value={editValue}
                        autoFocus
                        onChange={(event) => setEditValue(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === "Enter") saveEdit(tag);
                          if (event.key === "Escape") setEditingId(null);
                        }}
                      />
                    ) : (
                      <strong>{tag.name}</strong>
                    )}
                  </td>
                  <td className="datagrid-muted">
                    {usesOf(tag) === 0
                      ? t("controlAdmin:tags.usedNowhere")
                      : TAG_APPS.filter((app) => tag.uses[app] > 0).map((app) => `${appLabel(app)} ${tag.uses[app]}`).join(" · ")}
                  </td>
                  <td className="col-num datagrid-muted">{countIn(tag)}</td>
                  <td className="col-actions">
                    <div className="row-actions">
                      {editingId === tag.id ? (
                        <>
                          <Button variant="icon" title={t("controlAdmin:tags.saveTitle")} disabled={busyId === tag.id} onClick={() => saveEdit(tag)}>
                            <Check size={15} />
                          </Button>
                          <Button variant="icon" title={t("common.cancel")} disabled={busyId === tag.id} onClick={() => setEditingId(null)}>
                            <X size={15} />
                          </Button>
                        </>
                      ) : (
                        <>
                          <Button variant="icon" title={t("controlAdmin:tags.renameTag")} onClick={() => startEdit(tag)}>
                            <Pencil size={15} />
                          </Button>
                          <Button variant="icon" danger title={t("controlAdmin:tags.deleteTag")} onClick={() => setPendingDelete(tag)}>
                            <Trash2 size={15} />
                          </Button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
              {visible.length === 0 && (
                <tr><td colSpan={4} className="management-empty">{term ? t("controlAdmin:tags.noMatch") : t("controlAdmin:tags.noneUsedIn")}</td></tr>
              )}
            </tbody>
          </table>
        </div>
        {visible.length > paged.length && (
          <div className="tag-list-more">
            <Button
              variant="secondary" compact
              onClick={() => setLimit((current) => current + TAG_PAGE_SIZE)}
            >
              {t("controlAdmin:tags.showMore", { count: visible.length - paged.length })}
            </Button>
          </div>
        )}
        </>
      )}

      {createOpen && (
        <Modal
          title={t("controlAdmin:tags.newTag")}
          className="create-tag-modal"
          busy={creating}
          onClose={() => setCreateOpen(false)}
          onSubmit={(event) => {
            event.preventDefault();
            void createTag();
          }}
        >
            <label className="field">
              <span>{t("controlAdmin:tags.tagName")}</span>
              <input
                autoFocus
                maxLength={120}
                value={newTagName}
                onChange={(event) => setNewTagName(event.target.value)}
              />
            </label>
            <p>{t("controlAdmin:tags.modalNote")}</p>
            {error && <MessageBox tone="error" title={t("controlAdmin:tags.createFailed")}>{error}</MessageBox>}
            <div className="modal-actions">
              <Button variant="secondary" onClick={() => setCreateOpen(false)} disabled={creating}>
                {t("common.cancel")}
              </Button>
              <Button variant="primary" type="submit" disabled={creating || !newTagName.trim()}>
                <Plus size={15} aria-hidden="true" />
                {creating ? t("controlAdmin:tags.creating") : t("controlAdmin:tags.createTag")}
              </Button>
            </div>
        </Modal>
      )}

      {pendingDelete && (
        <ConfirmDialog
          title={t("controlAdmin:tags.deleteDialogTitle", { name: pendingDelete.name })}
          confirmLabel={t("controlAdmin:tags.deleteTag")}
          busyLabel={t("controlAdmin:tags.deleting")}
          confirmIcon={<Trash2 size={15} />}
          danger
          busy={busyId !== null}
          onConfirm={deleteTag}
          onCancel={() => setPendingDelete(null)}
        >
          {usesOf(pendingDelete) === 0
            ? t("controlAdmin:tags.deleteBodyUnused")
            : t("controlAdmin:tags.deleteBody", { count: usesOf(pendingDelete) })}
        </ConfirmDialog>
      )}
    </>
  );
}
