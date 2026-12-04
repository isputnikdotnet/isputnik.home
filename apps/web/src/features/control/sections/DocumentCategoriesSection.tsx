import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ArrowDown, ArrowUp, Plus, RefreshCw, Shapes } from "lucide-react";
import { ApiError, api } from "../../../api";
import { SelectField } from "../../../shared/SelectField";
import { formatDate } from "../../../shared/dates";
import { PERIODS, periodKey, periodLabel, periodValue, type PeriodKey } from "../../documents/retention";
import { Button } from "../../../shared/Button";
import { ConfirmDialog } from "../../../shared/ConfirmDialog";
import { Field } from "../../../shared/Field";
import { AddRow, GroupedList, NavRow } from "../../../shared/GroupedList";
import { MessageBox } from "../../../shared/MessageBox";
import { Modal } from "../../../shared/Modal";
import { ControlSectionHead } from "../ControlSectionHead";
import { KeywordChip } from "./CategoriesSection";
import { CategoryKindSwitch } from "./CategoryKindSwitch";
import { IconPicker } from "../../../shared/IconPicker";
import { DOCUMENT_CATEGORY_ICONS, DocumentCategoryIcon } from "../../audiobooks/categoryIcons";

type RuleFrom = "expiry" | "archive" | "paper" | "added";

interface Category {
  id: string;
  name: string;
  sortOrder: number;
  /** Its icon's key; null: a folder. */
  icon: string | null;
  documents: number;
  /** Its retention rule (L3); null: kept forever. */
  retention: { from: RuleFrom; months: number; days: number } | null;
}

type Preview = { documents: number; earliest: string | null; dueNow: number } | "locked" | null;

/** A word that files a document with no category into one (keywords.ts). */
interface Keyword {
  id: string;
  categoryId: string;
  keyword: string;
  priority: number;
}

const URL = "/api/library/manage/document-categories";
const KEYWORDS_URL = "/api/library/manage/document-keywords";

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
  const [icon, setIcon] = useState("folder");
  // The rule being edited in the open category's window.
  const [ruleOn, setRuleOn] = useState(false);
  const [ruleFrom, setRuleFrom] = useState<RuleFrom>("paper");
  const [rulePeriod, setRulePeriod] = useState<PeriodKey | "">("m84");
  const [preview, setPreview] = useState<Preview>(null);
  // Keywords live in the documents database: "locked" while it is.
  const [keywords, setKeywords] = useState<Keyword[] | "locked" | null>(null);
  const [keywordText, setKeywordText] = useState("");
  const [keywordPriority, setKeywordPriority] = useState("20");
  const [keywordError, setKeywordError] = useState("");
  const [keywordNotice, setKeywordNotice] = useState("");
  const [applying, setApplying] = useState(false);
  const [applied, setApplied] = useState<number | null>(null);

  const openCategory = (category: Category) => {
    setName(category.name);
    setIcon(category.icon ?? "folder");
    setDialogError("");
    setRuleOn(category.retention !== null);
    setRuleFrom(category.retention?.from ?? "paper");
    setRulePeriod(category.retention ? periodKey(category.retention.months, category.retention.days) : "m84");
    setPreview(null);
    setKeywordText("");
    setKeywordError("");
    setKeywordNotice("");
    setOpen(category);
  };
  const ruleNow = ruleOn ? { from: ruleFrom, ...periodValue(rulePeriod) } : null;
  const ruleChanged = open !== null && JSON.stringify(ruleNow) !== JSON.stringify(open.retention);
  const iconChanged = open !== null && icon !== (open.icon ?? "folder");

  // Before a changed rule is saved, say what it would schedule.
  useEffect(() => {
    if (!open || !ruleChanged || !ruleNow) { setPreview(null); return undefined; }
    let live = true;
    setPreview(null);
    const timer = setTimeout(() => {
      api<{ documents: number; earliest: string | null; dueNow: number }>(`${URL}/${encodeURIComponent(open.id)}/retention/preview`, { method: "POST", body: JSON.stringify({ rule: ruleNow }) })
        .then((answer) => { if (live) setPreview(answer); })
        .catch((err: unknown) => { if (live) setPreview(err instanceof ApiError && err.status === 423 ? "locked" : null); });
    }, 250);
    return () => { live = false; clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- ruleNow is rebuilt each render from these
  }, [open, ruleChanged, ruleOn, ruleFrom, rulePeriod]);

  const ruleSummary = (rule: Category["retention"]) => rule
    ? t("control:documentCategories.retentionValue", { period: periodLabel(t, periodKey(rule.months, rule.days) || "m12"), from: t(`common:documents.retention.froms.${rule.from}`).toLowerCase() })
    : undefined;

  const save = () => {
    if (!open) return;
    void run(async () => {
      let answer: { categories: Category[] } | null = null;
      if (name.trim() !== open.name) {
        answer = await api<{ categories: Category[] }>(`${URL}/${encodeURIComponent(open.id)}`, { method: "PATCH", body: JSON.stringify({ name: name.trim() }) });
      }
      if (iconChanged) {
        answer = await api<{ categories: Category[] }>(`${URL}/${encodeURIComponent(open.id)}/icon`, { method: "PUT", body: JSON.stringify({ icon }) });
      }
      if (ruleChanged) {
        answer = await api<{ categories: Category[] }>(`${URL}/${encodeURIComponent(open.id)}/retention`, { method: "PUT", body: JSON.stringify({ rule: ruleNow }) });
      }
      return answer ?? { categories: categories ?? [] };
    }, closeAll);
  };

  const load = useCallback(() => {
    api<{ categories: Category[] }>(URL)
      .then((answer) => { setCategories(answer.categories); setError(""); })
      .catch((err) => setError(err instanceof Error ? err.message : t("control:documentCategories.loadFailed")));
  }, [t]);
  useEffect(load, [load]);

  const loadKeywords = useCallback(() => {
    api<{ keywords: Keyword[] }>(KEYWORDS_URL)
      .then((answer) => setKeywords(answer.keywords))
      .catch((err: unknown) => setKeywords(err instanceof ApiError && err.status === 423 ? "locked" : []));
  }, []);
  useEffect(loadKeywords, [loadKeywords]);

  // Keywords are saved as they change, apart from the window's Save.
  const keywordWork = async <T extends { keywords: Keyword[] }>(work: () => Promise<T>): Promise<T> => {
    setKeywordError("");
    setKeywordNotice("");
    try {
      const answer = await work();
      setKeywords(answer.keywords);
      return answer;
    } catch (err) {
      setKeywordError(err instanceof Error ? err.message : t("common:errors.unableToSave"));
      throw err;
    }
  };
  const addKeywords = () => {
    if (!open) return;
    const words = keywordText.split(",").map((word) => word.trim()).filter(Boolean);
    if (words.length === 0) return;
    void keywordWork(() => api<{ keywords: Keyword[]; added: string[]; taken: string[] }>(KEYWORDS_URL, {
      method: "POST",
      body: JSON.stringify({ categoryId: open.id, keywords: words, priority: Math.min(100, Math.max(0, Number(keywordPriority) || 20)) })
    })).then((answer) => {
      setKeywordText("");
      if (answer.taken.length > 0) setKeywordNotice(t("control:documentCategories.keywordsTaken", { count: answer.taken.length, words: answer.taken.join(", ") }));
    }).catch(() => undefined);
  };
  const changeKeyword = (id: string, change: { keyword?: string; priority?: number }) =>
    keywordWork(() => api<{ keywords: Keyword[] }>(`${KEYWORDS_URL}/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(change) })).then(() => undefined);
  const removeKeyword = (id: string) => {
    void keywordWork(() => api<{ keywords: Keyword[] }>(`${KEYWORDS_URL}/${encodeURIComponent(id)}`, { method: "DELETE" })).catch(() => undefined);
  };

  // File every document without a category by its keywords.
  const applyKeywords = async () => {
    setApplying(true);
    setApplied(null);
    setError("");
    try {
      const answer = await api<{ categorized: number }>(`${KEYWORDS_URL}/apply`, { method: "POST", body: "{}" });
      setApplied(answer.categorized);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("control:documentCategories.applyFailed"));
    } finally {
      setApplying(false);
    }
  };
  const keywordsOf = (category: Category) => Array.isArray(keywords) ? keywords.filter((keyword) => keyword.categoryId === category.id) : [];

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
  // Deleting a category takes its keywords with it.
  const closeAfterDelete = () => { closeAll(); loadKeywords(); };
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
      <ControlSectionHead section="documentCategories" icon={<Shapes size={30} />} iconClassName="gold" description={t("control:documentCategories.headDescription")}>
        <Button
          variant="secondary"
          onClick={() => void applyKeywords()}
          disabled={applying || !Array.isArray(keywords) || keywords.length === 0}
          title={t("control:documentCategories.applyTitle")}
        >
          <RefreshCw size={15} aria-hidden="true" /> {applying ? t("control:documentCategories.applying") : t("control:documentCategories.apply")}
        </Button>
      </ControlSectionHead>
      <CategoryKindSwitch current="documentCategories" />
      {error && <MessageBox tone="error" title={t("control:documentCategories.loadFailedTitle")}>{error}</MessageBox>}
      {applied !== null && (
        <MessageBox tone="success" title={t("control:documentCategories.appliedTitle")}>
          {applied === 0 ? t("control:documentCategories.appliedNone") : t("control:documentCategories.applied", { count: applied })}
        </MessageBox>
      )}
      {keywords === "locked" && <MessageBox tone="info" title={t("control:documentCategories.keywordsTitle")}>{t("control:documentCategories.keywordsLocked")}</MessageBox>}

      <GroupedList id="document-categories" title={t("control:documentCategories.listTitle")} note={t("control:documentCategories.listNote")}>
        <AddRow icon={<Plus size={17} />} label={t("control:documentCategories.add")} onClick={() => { setName(""); setDialogError(""); setAdding(true); }} />
        {(categories ?? []).map((category) => (
          <NavRow
            key={category.id}
            icon={<DocumentCategoryIcon icon={category.icon} size={17} />}
            label={category.name}
            value={t("control:documentCategories.count", { count: category.documents })}
            sub={[ruleSummary(category.retention), keywordsOf(category).length > 0 ? t("control:documentCategories.keywordCount", { count: keywordsOf(category).length }) : undefined].filter(Boolean).join(" · ") || undefined}
            onClick={() => openCategory(category)}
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
          onSubmit={(event) => { event.preventDefault(); save(); }}
        >
          <Field label={t("control:documentCategories.nameLabel")} value={name} onChange={setName} />
          <div className="field">
            <span>{t("control:documentCategories.iconLabel")}</span>
            <IconPicker
              label={t("control:documentCategories.iconLabel")}
              value={icon}
              onChange={setIcon}
              disabled={busy}
              options={DOCUMENT_CATEGORY_ICONS.map((key) => ({ value: key, label: t(`common:documents.icons.${key}`), icon: <DocumentCategoryIcon icon={key} size={18} /> }))}
            />
          </div>
          <SelectField
            label={t("control:documentCategories.retentionLabel")}
            value={ruleOn ? "delete" : "keep"}
            onChange={(value) => setRuleOn(value === "delete")}
            disabled={busy}
            options={[{ value: "keep", label: t("control:documentCategories.retentionNone") }, { value: "delete", label: t("control:documentCategories.retentionDelete") }]}
          />
          {ruleOn && (
            <div className="document-category-rule">
              <SelectField
                label={t("common:documents.retention.from")}
                value={ruleFrom}
                onChange={setRuleFrom}
                disabled={busy}
                options={(["paper", "expiry", "archive", "added"] as const).map((from) => ({ value: from, label: t(`common:documents.retention.froms.${from}`) }))}
              />
              <SelectField
                label={t("common:documents.retention.after")}
                value={rulePeriod}
                onChange={setRulePeriod}
                disabled={busy}
                options={PERIODS.map((key) => ({ value: key, label: periodLabel(t, key) }))}
              />
            </div>
          )}
          <p className="muted">{t("control:documentCategories.retentionNote")}</p>
          {ruleChanged && ruleOn && (
            <MessageBox tone={preview !== null && preview !== "locked" && preview.dueNow > 0 ? "warning" : "info"} title={t("control:documentCategories.retentionLabel")}>
              {preview === null ? t("control:documentCategories.previewLoading")
                : preview === "locked" ? t("control:documentCategories.previewLocked")
                : preview.documents === 0 ? t("control:documentCategories.previewNone")
                : <>
                    {t("control:documentCategories.preview", { count: preview.documents, date: formatDate(preview.earliest!, "long", { utc: true }) })}
                    {preview.dueNow > 0 && <> {t("control:documentCategories.previewDue", { count: preview.dueNow })}</>}
                  </>}
            </MessageBox>
          )}
          <section className="document-category-keywords" aria-labelledby="document-category-keywords-title">
            <h3 id="document-category-keywords-title">{t("control:documentCategories.keywordsTitle")}</h3>
            <p className="muted">{t("control:documentCategories.keywordsNote")}</p>
            {keywords === "locked" ? (
              <MessageBox tone="info" title={t("control:documentCategories.keywordsTitle")}>{t("control:documentCategories.keywordsLocked")}</MessageBox>
            ) : (
              <>
                {keywordsOf(open).length > 0 && (
                  <div className="category-keyword-grid">
                    {keywordsOf(open).map((keyword) => (
                      <KeywordChip
                        key={keyword.id}
                        alias={keyword}
                        onSaveKeyword={(id, word) => changeKeyword(id, { keyword: word })}
                        onSavePriority={(id, priority) => { void changeKeyword(id, { priority: Math.min(100, Math.max(0, Math.round(priority))) }).catch(() => undefined); }}
                        onDelete={removeKeyword}
                      />
                    ))}
                  </div>
                )}
                <div className="category-quick-add">
                  <label className="field">
                    <span>{t("control:documentCategories.keywordAdd")}</span>
                    <input
                      value={keywordText}
                      onChange={(event) => setKeywordText(event.target.value)}
                      onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); addKeywords(); } }}
                      placeholder={t("control:documentCategories.keywordPlaceholder")}
                      maxLength={400}
                    />
                  </label>
                  <label className="field">
                    <span>{t("control:documentCategories.keywordPriority")}</span>
                    <input type="number" min={0} max={100} value={keywordPriority} onChange={(event) => setKeywordPriority(event.target.value)} />
                  </label>
                  <Button variant="secondary" compact disabled={!keywordText.trim()} onClick={addKeywords}>{t("control:documentCategories.keywordAddButton")}</Button>
                </div>
                {keywordNotice && <MessageBox tone="warning" title={t("control:documentCategories.keywordsTitle")}>{keywordNotice}</MessageBox>}
                {keywordError && <MessageBox tone="error" title={t("common:errors.unableToSave")}>{keywordError}</MessageBox>}
              </>
            )}
          </section>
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
            <Button variant="primary" type="submit" disabled={busy || name.trim() === "" || (name.trim() === open.name && !ruleChanged && !iconChanged) || (ruleOn && !rulePeriod)}>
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
          onConfirm={() => void run(() => api<{ categories: Category[] }>(`${URL}/${encodeURIComponent(deleting.id)}`, { method: "DELETE" }), closeAfterDelete)}
          onCancel={() => setDeleting(null)}
        >
          {t("control:documentCategories.deleteBody", { count: deleting.documents })}
        </ConfirmDialog>
      )}
    </>
  );
}
