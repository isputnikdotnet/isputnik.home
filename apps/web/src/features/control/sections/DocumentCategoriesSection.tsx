import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ArrowDown, ArrowUp, FolderKanban, Plus, Shapes } from "lucide-react";
import { api } from "../../../api";
import { Button } from "../../../shared/Button";
import { ConfirmDialog } from "../../../shared/ConfirmDialog";
import { Field } from "../../../shared/Field";
import { AddRow, GroupedList, NavRow } from "../../../shared/GroupedList";
import { MessageBox } from "../../../shared/MessageBox";
import { Modal } from "../../../shared/Modal";
import { ControlSectionHead } from "../ControlSectionHead";

interface Category {
  id: string;
  name: string;
  sortOrder: number;
  documents: number;
}

const URL = "/api/library/manage/document-categories";

// Documents › Document categories: the list of kinds of paper (Taxes, Medical,
// House) a document can be filed under — one per document, like a book's
// category. A row opens the category: rename it, move it, or delete it. Saved as
// changed. Deleting a category leaves its documents with none; no file is touched.
export function DocumentCategoriesSection() {
  const { t } = useTranslation(["common", "control"]);
  const [categories, setCategories] = useState<Category[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [dialogError, setDialogError] = useState("");
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState<Category | null>(null);
  const [deleting, setDeleting] = useState<Category | null>(null);
  const [name, setName] = useState("");

  const load = useCallback(() => {
    api<{ categories: Category[] }>(URL)
      .then((answer) => { setCategories(answer.categories); setError(""); })
      .catch((err) => setError(err instanceof Error ? err.message : t("control:documentCategories.loadFailed")));
  }, [t]);
  useEffect(load, [load]);

  const run = async (work: () => Promise<{ categories: Category[] }>, after?: (list: Category[]) => void) => {
    setBusy(true);
    setDialogError("");
    try {
      const answer = await work();
      setCategories(answer.categories);
      after?.(answer.categories);
    } catch (err) {
      setDialogError(err instanceof Error ? err.message : t("common:errors.unableToSave"));
    } finally {
      setBusy(false);
    }
  };

  const closeAll = () => { setAdding(false); setOpen(null); setDeleting(null); setDialogError(""); };
  const move = (category: Category, by: -1 | 1) => {
    if (!categories) return;
    const ids = categories.map((entry) => entry.id);
    const at = ids.indexOf(category.id);
    const to = at + by;
    if (at < 0 || to < 0 || to >= ids.length) return;
    [ids[at], ids[to]] = [ids[to], ids[at]];
    void run(() => api<{ categories: Category[] }>(`${URL}/order`, { method: "PUT", body: JSON.stringify({ ids }) }),
      (list) => setOpen(list.find((entry) => entry.id === category.id) ?? null));
  };
  const index = open && categories ? categories.findIndex((entry) => entry.id === open.id) : -1;

  return (
    <>
      <ControlSectionHead section="documentCategories" icon={<Shapes size={30} />} iconClassName="gold" description={t("control:documentCategories.headDescription")} />
      {error && <MessageBox tone="error" title={t("control:documentCategories.loadFailedTitle")}>{error}</MessageBox>}

      <GroupedList id="document-categories" title={t("control:documentCategories.listTitle")} note={t("control:documentCategories.listNote")}>
        <AddRow icon={<Plus size={17} />} label={t("control:documentCategories.add")} onClick={() => { setName(""); setDialogError(""); setAdding(true); }} />
        {(categories ?? []).map((category) => (
          <NavRow
            key={category.id}
            icon={<FolderKanban size={17} />}
            label={category.name}
            value={t("control:documentCategories.count", { count: category.documents })}
            onClick={() => { setName(category.name); setDialogError(""); setOpen(category); }}
          />
        ))}
      </GroupedList>

      {adding && (
        <Modal
          variant="card"
          title={t("control:documentCategories.addTitle")}
          busy={busy}
          onClose={closeAll}
          onSubmit={(event) => { event.preventDefault(); void run(() => api<{ categories: Category[] }>(URL, { method: "POST", body: JSON.stringify({ name: name.trim() }) }), closeAll); }}
        >
          <Field label={t("control:documentCategories.nameLabel")} value={name} onChange={setName} placeholder={t("control:documentCategories.namePlaceholder")} />
          {dialogError && <MessageBox tone="error" title={t("common:errors.unableToSave")}>{dialogError}</MessageBox>}
          <div className="modal-actions">
            <Button variant="secondary" disabled={busy} onClick={closeAll}>{t("common:common.cancel")}</Button>
            <Button variant="primary" type="submit" disabled={busy || name.trim() === ""}>
              {busy ? t("control:documentCategories.creating") : t("control:documentCategories.create")}
            </Button>
          </div>
        </Modal>
      )}

      {open && !deleting && (
        <Modal
          variant="card"
          title={open.name}
          subtitle={t("control:documentCategories.count", { count: open.documents })}
          busy={busy}
          onClose={closeAll}
          onSubmit={(event) => {
            event.preventDefault();
            void run(() => api<{ categories: Category[] }>(`${URL}/${encodeURIComponent(open.id)}`, { method: "PATCH", body: JSON.stringify({ name: name.trim() }) }), closeAll);
          }}
        >
          <Field label={t("control:documentCategories.nameLabel")} value={name} onChange={setName} />
          <div className="document-category-order">
            <Button variant="secondary" compact disabled={busy || index <= 0} onClick={() => move(open, -1)}>
              <ArrowUp size={15} aria-hidden="true" />
              <span>{t("control:documentCategories.moveUp")}</span>
            </Button>
            <Button variant="secondary" compact disabled={busy || index < 0 || index >= (categories?.length ?? 0) - 1} onClick={() => move(open, 1)}>
              <ArrowDown size={15} aria-hidden="true" />
              <span>{t("control:documentCategories.moveDown")}</span>
            </Button>
          </div>
          {dialogError && <MessageBox tone="error" title={t("common:errors.unableToSave")}>{dialogError}</MessageBox>}
          <div className="modal-actions">
            <Button variant="text" danger disabled={busy} onClick={() => setDeleting(open)}>{t("control:documentCategories.delete")}</Button>
            <Button variant="secondary" disabled={busy} onClick={closeAll}>{t("common:common.cancel")}</Button>
            <Button variant="primary" type="submit" disabled={busy || name.trim() === "" || name.trim() === open.name}>
              {busy ? t("control:documentCategories.saving") : t("control:documentCategories.save")}
            </Button>
          </div>
        </Modal>
      )}

      {deleting && (
        <ConfirmDialog
          title={t("control:documentCategories.deleteTitle", { name: deleting.name })}
          confirmLabel={t("control:documentCategories.deleteConfirm")}
          busyLabel={t("control:documentCategories.deleting")}
          danger
          busy={busy}
          error={dialogError}
          onConfirm={() => void run(() => api<{ categories: Category[] }>(`${URL}/${encodeURIComponent(deleting.id)}`, { method: "DELETE" }), closeAll)}
          onCancel={() => setDeleting(null)}
        >
          {t("control:documentCategories.deleteBody", { count: deleting.documents })}
        </ConfirmDialog>
      )}
    </>
  );
}
