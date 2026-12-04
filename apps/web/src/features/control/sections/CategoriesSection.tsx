import { useCallback, useEffect, useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import { ArrowLeft, Check, List, Pencil, Plus, RefreshCw, Search, Shapes, Tags as TagsIcon, Trash2, Upload, X } from "lucide-react";
import { api } from "../../../api";
import { controlHref, navigate } from "../../../router";
import { Button } from "../../../shared/Button";
import { ConfirmDialog } from "../../../shared/ConfirmDialog";
import { MessageBox } from "../../../shared/MessageBox";
import { SelectField } from "../../../shared/SelectField";
import { ControlSectionHead } from "../ControlSectionHead";
import { currentFrom } from "../nav";
import { CategoryKindSwitch } from "./CategoryKindSwitch";
import { CategoryIcon, CATEGORY_ICON_KEYS } from "../../audiobooks/categoryIcons";
import type { TagSummary } from "../../audiobooks/types";

// The editor is shared by Ebooks and Audiobooks: moving between its list and a
// category keeps the ?from= it was opened with, so the page stays in that workspace.
function categoriesHref(suffix = ""): string {
  const from = currentFrom();
  return `${controlHref("categories")}${suffix}${from ? `?from=${encodeURIComponent(from)}` : ""}`;
}

interface ManageCategory {
  id: string;
  key: string;
  name: string;
  sortOrder: number;
  icon: string | null;
  imageUrl: string | null;
  bookCount: number;
  mappingCount: number;
}

interface ManageAlias {
  id: string;
  keyword: string;
  priority: number;
  categoryId: string;
  categoryKey: string;
  categoryName: string;
}

type CategoryEditorTab = "mappings" | "tags";

const TAG_PAGE_SIZE = 60;

function normalizeKeyword(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[/_|]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

async function loadCategoryAdminData() {
  const [cats, als] = await Promise.all([
    api<{ categories: ManageCategory[] }>("/api/library/manage/categories"),
    api<{ aliases: ManageAlias[] }>("/api/library/manage/aliases")
  ]);
  return { categories: cats.categories, aliases: als.aliases };
}

async function loadCategoryListData() {
  const cats = await api<{ categories: ManageCategory[] }>("/api/library/manage/categories");
  return { categories: cats.categories };
}

export function CategoriesSection() {
  const { t } = useTranslation(["common", "control"]);
  const [categories, setCategories] = useState<ManageCategory[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [rematching, setRematching] = useState(false);
  const [orderSavingId, setOrderSavingId] = useState("");
  const [orderDraft, setOrderDraft] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setError("");
    try {
      const data = await loadCategoryListData();
      setCategories(data.categories);
      setOrderDraft(Object.fromEntries(data.categories.map((category) => [category.id, String(category.sortOrder)])));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("control:categories.unableToLoad"));
    }
  }, [t]);

  useEffect(() => { load(); }, [load]);

  const flash = (message: string) => {
    setNotice(message);
    setTimeout(() => setNotice(""), 4000);
  };

  const saveCategoryOrder = async (category: ManageCategory) => {
    const sortOrder = Number(orderDraft[category.id] ?? category.sortOrder);
    if (!Number.isFinite(sortOrder)) return;
    setOrderSavingId(category.id);
    setError("");
    try {
      await api(`/api/library/manage/categories/${category.id}`, {
        method: "PATCH",
        body: JSON.stringify({ sortOrder })
      });
      await load();
      flash(t("control:categories.orderSaved"));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("control:categories.unableToSaveOrder"));
    } finally {
      setOrderSavingId("");
    }
  };

  const rematch = async () => {
    setRematching(true);
    setError("");
    try {
      const { changed } = await api<{ changed: number }>("/api/library/manage/rematch", { method: "POST", body: "{}" });
      await load();
      flash(t("control:categories.rematchedSummary", { count: changed }));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("control:categories.unableToRematch"));
    } finally {
      setRematching(false);
    }
  };

  return (
    <>
      <ControlSectionHead section="categories" icon={<Shapes size={30} />} description={t("control:categories.description")}>
        <div className="category-head-actions">
          <Button variant="primary" onClick={() => navigate(categoriesHref("/new"))}>
            <Plus size={16} /> {t("control:categories.addCategory")}
          </Button>
          <Button variant="secondary" onClick={rematch} disabled={rematching} title={t("control:categories.rematchTitle")}>
            <RefreshCw size={15} /> {rematching ? t("control:categories.rematching") : t("control:categories.rematchAll")}
          </Button>
        </div>
      </ControlSectionHead>
      <CategoryKindSwitch current="categories" />

      <details className="category-help-panel category-help-disclosure">
        <summary className="category-help-summary">
          <List size={18} />
          <span>{t("control:categories.helpDisclosure")}</span>
        </summary>
        <div className="category-help-grid">
          <div className="category-help-item">
            <strong>{t("control:categories.helpTagsSourceTitle")}</strong>
            <span>{t("control:categories.helpTagsSourceBody")}</span>
          </div>
          <div className="category-help-item">
            <strong>{t("control:categories.helpMappingsTitle")}</strong>
            <span>{t("control:categories.helpMappingsBody")}</span>
          </div>
          <div className="category-help-item">
            <strong>{t("control:categories.helpPriorityTitle")}</strong>
            <span>{t("control:categories.helpPriorityBody")}</span>
          </div>
          <div className="category-help-item">
            <strong>{t("control:categories.helpFallbackTitle")}</strong>
            <span>{t("control:categories.helpFallbackBody")}</span>
          </div>
        </div>
        <div className="category-help-example">
          <strong>{t("control:categories.helpExampleTitle")}</strong>
          <span>
            <Trans i18nKey="categories.helpExampleBody" ns="control" components={{ code: <code /> }} />
          </span>
        </div>
        <p className="category-help-note">
          <Trans i18nKey="categories.helpNote" ns="control" components={{ bold: <strong /> }} />
        </p>
      </details>

      {error && <MessageBox tone="error" title={t("control:categories.errorTitle")}>{error}</MessageBox>}
      {notice && <MessageBox tone="success" title={t("control:categories.doneTitle")}>{notice}</MessageBox>}

      <div className="datagrid-wrap" style={{ marginTop: 12 }}>
        <table className="datagrid datagrid-phone-stack stack-actions-below">
          <thead>
            <tr>
              <th className="col-scan"></th><th>{t("control:categories.thName")}</th>
              <th className="col-num">{t("control:categories.thOrder")}</th><th className="col-num">{t("control:categories.thBooks")}</th><th className="col-num">{t("control:categories.thMappings")}</th><th className="col-actions"></th>
            </tr>
          </thead>
          <tbody>
            {categories.map((category) => {
              const draftOrder = orderDraft[category.id] ?? String(category.sortOrder);
              const orderDirty = Number(draftOrder) !== category.sortOrder;
              return (
                <tr key={category.id}>
                  <td className="col-scan">
                    <div className="category-preview" aria-hidden="true">
                      {category.imageUrl ? <img src={category.imageUrl} alt="" /> : <CategoryIcon icon={category.icon} size={20} />}
                    </div>
                  </td>
                  <td className="col-title">
                    <div className="category-name-cell">
                      <strong>{category.name}</strong>
                      <span>{category.key}</span>
                    </div>
                  </td>
                  <td className="col-num" data-label={t("control:categories.thOrder")}>
                    <input
                      className="library-filter"
                      style={{ minWidth: 60, width: 60 }}
                      type="number"
                      value={draftOrder}
                      onChange={(event) => setOrderDraft((current) => ({ ...current, [category.id]: event.target.value }))}
                    />
                  </td>
                  <td className="col-num datagrid-muted" data-label={t("control:categories.thBooks")}>{category.bookCount}</td>
                  <td className="col-num datagrid-muted" data-label={t("control:categories.thMappings")}>{category.mappingCount}</td>
                  <td className="col-actions">
                    <div className="category-actions-cell">
                      <Button
                        variant="secondary" compact
                        disabled={!orderDirty || orderSavingId === category.id}
                        onClick={() => saveCategoryOrder(category)}
                      >
                        <Check size={14} /> {t("control:categories.saveOrder")}
                      </Button>
                      <Button variant="secondary" compact onClick={() => navigate(categoriesHref(`/${category.id}`))}>
                        <Pencil size={14} /> {t("control:categories.edit")}
                      </Button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

    </>
  );
}

// One mapped-keyword row: the keyword text is edit-in-place (blur or Enter to save,
// Escape to cancel), the priority saves on blur, and a duplicate-keyword rejection
// reverts the field. Local state keeps the in-progress edit isolated per row.
// Document categories' keywords use it too (DocumentCategoriesSection).
export function KeywordChip({ alias, onSaveKeyword, onSavePriority, onDelete }: {
  alias: Pick<ManageAlias, "id" | "keyword" | "priority">;
  onSaveKeyword: (id: string, keyword: string) => Promise<void>;
  onSavePriority: (id: string, priority: number) => void;
  onDelete: (id: string) => void;
}) {
  const { t } = useTranslation(["common", "control"]);
  const [text, setText] = useState(alias.keyword);
  const [busy, setBusy] = useState(false);
  // Re-sync when the list reloads (e.g. after a successful rename). This one has to
  // follow the prop and cannot be seeded on open instead: the row is always a live
  // field, and the server NORMALIZES a keyword as it stores it ("Sci-Fi" → "sci
  // fi"), so what was typed is not what the mapping ends up being called.
  useEffect(() => { setText(alias.keyword); }, [alias.keyword]);

  const commit = async () => {
    const next = text.trim();
    if (!next || next === alias.keyword) { setText(alias.keyword); return; }
    setBusy(true);
    try {
      await onSaveKeyword(alias.id, next);
    } catch {
      setText(alias.keyword); // the parent surfaces the reason; just revert the field
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="category-keyword-chip">
      <input
        className="category-keyword-name"
        aria-label={t("control:categories.keywordAria", { keyword: alias.keyword })}
        value={text}
        disabled={busy}
        onChange={(event) => setText(event.target.value)}
        onBlur={() => void commit()}
        onKeyDown={(event) => {
          if (event.key === "Enter") { event.preventDefault(); event.currentTarget.blur(); }
          else if (event.key === "Escape") { setText(alias.keyword); event.currentTarget.blur(); }
        }}
      />
      <input
        aria-label={t("control:categories.priorityAria", { keyword: alias.keyword })}
        type="number"
        defaultValue={alias.priority}
        onBlur={(event) => {
          const nextPriority = Number(event.target.value);
          if (Number.isFinite(nextPriority) && nextPriority !== alias.priority) {
            onSavePriority(alias.id, nextPriority);
          }
        }}
      />
      <Button variant="bare" onClick={() => onDelete(alias.id)} aria-label={t("control:categories.deleteAria", { keyword: alias.keyword })}>
        <X size={16} />
      </Button>
    </div>
  );
}

export function CategoryEditorPage({ categoryId }: { categoryId: string | null }) {
  const { t } = useTranslation(["common", "control"]);
  const isNew = categoryId === null;
  const [aliases, setAliases] = useState<ManageAlias[]>([]);
  const [tags, setTags] = useState<TagSummary[]>([]);
  const [category, setCategory] = useState<ManageCategory | null>(null);
  const [editorTab, setEditorTab] = useState<CategoryEditorTab>("mappings");
  const [name, setName] = useState("");
  const [sortOrder, setSortOrder] = useState("0");
  const [icon, setIcon] = useState("layout-grid");
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreviewUrl, setImagePreviewUrl] = useState<string | null>(null);
  const [removeImage, setRemoveImage] = useState(false);
  const [keyword, setKeyword] = useState("");
  const [priority, setPriority] = useState("20");
  // Tags tab: filter + incremental paging (the scanned-tag list can run to hundreds).
  const [tagSearch, setTagSearch] = useState("");
  const [tagLimit, setTagLimit] = useState(TAG_PAGE_SIZE);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState(false);
  const [deleteError, setDeleteError] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      const [data, tagData] = await Promise.all([
        loadCategoryAdminData(),
        api<{ tags: TagSummary[] }>("/api/library/tags")
      ]);
      setAliases(data.aliases);
      setTags(tagData.tags);

      if (isNew) {
        const nextSortOrder = Math.min(Math.max(0, ...data.categories.filter((item) => item.key !== "general_other").map((item) => item.sortOrder)) + 1, 999);
        setCategory(null);
        setName("");
        setSortOrder(String(nextSortOrder));
        setIcon("layout-grid");
        setImageUrl(null);
        return;
      }

      const found = data.categories.find((item) => item.id === categoryId) ?? null;
      if (!found) {
        setError(t("control:categories.categoryNotFound"));
        setCategory(null);
        return;
      }
      setCategory(found);
      setName(found.name);
      setSortOrder(String(found.sortOrder));
      setIcon(found.icon ?? "layout-grid");
      setImageUrl(found.imageUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("control:categories.unableToLoadCategory"));
    }
  }, [categoryId, isNew, t]);

  // Refreshes the mapping list after an edit. It handles its own failure: the edit
  // itself already succeeded, so a failed re-read must neither surface as an
  // unhandled rejection nor be reported (or reverted) as a failed edit.
  const loadAliases = useCallback(async () => {
    try {
      const payload = await api<{ aliases: ManageAlias[] }>("/api/library/manage/aliases");
      setAliases(payload.aliases);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("control:categories.unableToLoadMappings"));
    }
  }, [t]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => () => {
    if (imagePreviewUrl) URL.revokeObjectURL(imagePreviewUrl);
  }, [imagePreviewUrl]);

  const flash = (message: string) => {
    setNotice(message);
    setTimeout(() => setNotice(""), 4000);
  };

  const chooseImage = (file: File) => {
    if (imagePreviewUrl) URL.revokeObjectURL(imagePreviewUrl);
    setImageFile(file);
    setImagePreviewUrl(URL.createObjectURL(file));
    setRemoveImage(false);
  };

  const clearImage = () => {
    if (imagePreviewUrl) URL.revokeObjectURL(imagePreviewUrl);
    setImageFile(null);
    setImagePreviewUrl(null);
    setRemoveImage(true);
  };

  const saveCategory = async () => {
    if (!name.trim()) return;
    setSaving(true);
    setError("");
    try {
      let id = category?.id ?? null;
      if (isNew) {
        const result = await api<{ category: ManageCategory }>("/api/library/manage/categories", {
          method: "POST",
          body: JSON.stringify({ name: name.trim(), sortOrder: Number(sortOrder) || 0, icon: icon || null })
        });
        id = result.category.id;
      } else if (id) {
        await api(`/api/library/manage/categories/${id}`, {
          method: "PATCH",
          body: JSON.stringify({ name: name.trim(), sortOrder: Number(sortOrder) || 0, icon: icon || null })
        });
      }

      if (id && imageFile) {
        await api<{ imageUrl: string }>(`/api/library/manage/categories/${id}/image`, {
          method: "PUT",
          headers: { "Content-Type": imageFile.type || "application/octet-stream" },
          body: imageFile
        });
      } else if (id && !isNew && removeImage && imageUrl) {
        await api(`/api/library/manage/categories/${id}/image`, { method: "DELETE" });
      }

      if (isNew && id) {
        navigate(categoriesHref(`/${id}`));
        return;
      }
      setImageFile(null);
      setImagePreviewUrl(null);
      setRemoveImage(false);
      await load();
      flash(t("control:categories.categorySaved"));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("control:categories.unableToSaveCategory"));
    } finally {
      setSaving(false);
    }
  };

  const deleteCategory = async () => {
    if (!category || category.key === "general_other") return;
    setDeleting(true);
    setDeleteError("");
    try {
      await api<{ movedBooks: number }>(`/api/library/manage/categories/${category.id}`, { method: "DELETE" });
      navigate(categoriesHref());
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : t("control:categories.unableToDeleteCategory"));
    } finally {
      setDeleting(false);
    }
  };

  const addCategoryAliases = async () => {
    if (!category?.id) return;
    const keywords = keyword
      .split(/[,\n]/)
      .map((item) => item.trim())
      .filter(Boolean);
    if (keywords.length === 0) return;
    setError("");
    try {
      for (const item of keywords) {
        await api("/api/library/manage/aliases", {
          method: "POST",
          body: JSON.stringify({ keyword: item, categoryId: category.id, priority: Number(priority) || 20 })
        });
      }
      setKeyword("");
      await loadAliases();
      flash(t("control:categories.mappingsAdded", { count: keywords.length }));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("control:categories.unableToAddMapping"));
    }
  };

  // Edit an existing mapping in place — its keyword text and/or its priority. Throws on
  // failure (e.g. a 409 when the new keyword collides) so the caller can revert its field.
  const patchAlias = async (id: string, patch: { keyword?: string; priority?: number }) => {
    setError("");
    try {
      await api(`/api/library/manage/aliases/${id}`, { method: "PATCH", body: JSON.stringify(patch) });
      await loadAliases();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("control:categories.unableToUpdateMapping"));
      throw err;
    }
  };

  const deleteAlias = async (id: string) => {
    setError("");
    try {
      await api(`/api/library/manage/aliases/${id}`, { method: "DELETE" });
      await loadAliases();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("control:categories.unableToDeleteMapping"));
    }
  };

  const addTagAsKeyword = async (tag: TagSummary) => {
    if (!category?.id) return;
    setError("");
    try {
      await api("/api/library/manage/aliases", {
        method: "POST",
        body: JSON.stringify({ keyword: tag.name, categoryId: category.id, priority: Number(priority) || 20 })
      });
      await loadAliases();
      flash(t("control:categories.tagAddedAsKeyword", { tag: tag.name }));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("control:categories.unableToAddTagAsKeyword"));
    }
  };

  const editorAliases = category ? aliases.filter((alias) => alias.categoryId === category.id) : [];
  const aliasByKeyword = new Map(aliases.map((alias) => [normalizeKeyword(alias.keyword), alias]));
  const tagTerm = tagSearch.trim().toLowerCase();
  const filteredTags = tagTerm ? tags.filter((tag) => tag.name.toLowerCase().includes(tagTerm)) : tags;
  const visibleTags = filteredTags.slice(0, tagLimit);
  const currentImageUrl = imagePreviewUrl ?? (!removeImage ? imageUrl : null);
  const canDelete = category && category.key !== "general_other";

  return (
    <div className="category-editor-page">
      <div className="category-editor-page-head">
        <Button variant="text" className="category-editor-back" onClick={() => navigate(categoriesHref())}>
          <ArrowLeft size={15} />
          {t("control:categories.backToCategories")}
        </Button>
        <div className="category-editor-title-row">
          <h1>{isNew ? t("control:categories.addCategoryTitle") : t("control:categories.editCategoryTitle")}</h1>
          <div className="category-head-actions">
            <Button variant="secondary" onClick={() => navigate(categoriesHref())} disabled={saving || deleting}>
              {t("control:ui.cancel")}
            </Button>
            <Button variant="primary" onClick={saveCategory} disabled={saving || deleting || !name.trim()}>
              <Check size={16} /> {saving ? t("control:ui.saving") : t("control:ui.saveChanges")}
            </Button>
          </div>
        </div>
      </div>

      {error && <MessageBox tone="error" title={t("control:categories.categoryErrorTitle")}>{error}</MessageBox>}
      {notice && <MessageBox tone="success" title={t("control:categories.doneTitle")}>{notice}</MessageBox>}

      <div className="category-editor-page-layout">
        <aside className="category-editor-side">
          <div className="category-large-preview" aria-hidden="true">
            {currentImageUrl ? (
              <img src={currentImageUrl} alt="" />
            ) : (
              <CategoryIcon icon={icon} size={44} />
            )}
          </div>

          <div className="category-image-actions">
            <label className="secondary-button compact-button">
              <Upload size={15} />
              <span>{t("control:categories.uploadImage")}</span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                style={{ display: "none" }}
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) chooseImage(file);
                  event.currentTarget.value = "";
                }}
              />
            </label>
            {currentImageUrl && (
              <Button variant="icon" danger onClick={clearImage} aria-label={t("control:categories.removeImageAria")}>
                <X size={15} />
              </Button>
            )}
          </div>

          <label className="field">
            <span>{t("control:categories.name")}</span>
            <input value={name} onChange={(event) => setName(event.target.value)} maxLength={80} />
          </label>

          <SelectField
            label={t("control:categories.icon")}
            value={icon}
            onChange={setIcon}
            options={CATEGORY_ICON_KEYS.map((key) => ({ value: key, label: key }))}
          />

          <label className="field">
            <span>{t("control:categories.order")}</span>
            <input type="number" min={0} max={999} value={sortOrder} onChange={(event) => setSortOrder(event.target.value)} />
          </label>

          {canDelete && (
            <div className="category-danger-zone">
              <Button
                variant="text"
                danger
                onClick={() => { setDeleteError(""); setDeleteConfirm(true); }}
                disabled={saving || deleting}
              >
                <Trash2 size={15} />
                {t("control:categories.deleteCategory")}
              </Button>
            </div>
          )}
          {canDelete && deleteConfirm && (
            <ConfirmDialog
              title={t("control:categories.deleteTitle", { name: category.name })}
              confirmLabel={t("control:categories.deleteCategory")}
              busyLabel={t("control:ui.deleting")}
              confirmIcon={<Trash2 size={15} aria-hidden="true" />}
              danger
              busy={deleting}
              error={deleteError}
              onConfirm={() => void deleteCategory()}
              onCancel={() => setDeleteConfirm(false)}
            >
              {category.bookCount > 0
                ? t("control:categories.deleteMovesBooks", { count: category.bookCount })
                : t("control:categories.deleteNoBooks")}{" "}
              {t("control:categories.deleteWhatSurvives")}
            </ConfirmDialog>
          )}
        </aside>

        <section className="category-editor-main">
          <div className="category-editor-tabs" role="tablist">
            <Button
              variant="tab"
              className="category-editor-tab"
              selected={editorTab === "mappings"}
              onClick={() => setEditorTab("mappings")}
            >
              <List size={18} />
              <span>{t("control:categories.mappingsTab")}</span>
              <strong>{editorAliases.length}</strong>
            </Button>
            <Button
              variant="tab"
              className="category-editor-tab"
              selected={editorTab === "tags"}
              onClick={() => setEditorTab("tags")}
            >
              <TagsIcon size={18} />
              <span>{t("control:categories.tagsTab")}</span>
              <strong>{tags.length}</strong>
            </Button>
          </div>

          {editorTab === "mappings" && (
            <>
              <div className="category-mapping-panel">
                <div className="category-mapping-head">
                  <div>
                    <h2>{t("control:categories.mappedKeywords")}</h2>
                    <span>{t("control:categories.keywordCount", { count: editorAliases.length })}</span>
                  </div>
                </div>

                <div className="category-keyword-grid">
                  {editorAliases.map((alias) => (
                    <KeywordChip
                      key={alias.id}
                      alias={alias}
                      onSaveKeyword={(id, kw) => patchAlias(id, { keyword: kw })}
                      onSavePriority={(id, p) => { void patchAlias(id, { priority: p }).catch(() => {}); }}
                      onDelete={deleteAlias}
                    />
                  ))}
                </div>
              </div>

              <div className="category-quick-add">
                <label className="field">
                  <span>{t("control:categories.addKeyword")}</span>
                  <input
                    value={keyword}
                    onChange={(event) => setKeyword(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        addCategoryAliases();
                      }
                    }}
                    placeholder={t("control:categories.addKeywordPlaceholder")}
                  />
                </label>
                <label className="field">
                  <span>{t("control:categories.defaultPriority")}</span>
                  <input type="number" min={0} max={999} value={priority} onChange={(event) => setPriority(event.target.value)} />
                </label>
                <Button
                  variant="primary"
                  onClick={addCategoryAliases}
                  disabled={!category || !keyword.trim()}
                >
                  {t("control:ui.add")}
                </Button>
              </div>
            </>
          )}

          {editorTab === "tags" && (
            <div className="category-mapping-panel">
              <div className="category-mapping-head">
                <div>
                  <h2>{t("control:categories.scannedTags")}</h2>
                  <span>
                    {tagTerm
                      ? t("control:categories.tagsMatchingCount", { shown: filteredTags.length, count: tags.length })
                      : t("control:categories.tagsAvailableCount", { count: tags.length })}
                  </span>
                </div>
                <label className="category-tag-priority">
                  <span>{t("control:categories.defaultPriority")}</span>
                  <input type="number" min={0} max={999} value={priority} onChange={(event) => setPriority(event.target.value)} />
                </label>
              </div>

              {tags.length > 0 && (
                <label className="search-field category-tag-search">
                  <Search size={17} aria-hidden="true" />
                  <input
                    type="search"
                    value={tagSearch}
                    onChange={(event) => { setTagSearch(event.target.value); setTagLimit(TAG_PAGE_SIZE); }}
                    placeholder={t("control:categories.searchTagsPlaceholder")}
                    aria-label={t("control:categories.searchTagsAria")}
                  />
                </label>
              )}

              {tags.length === 0 ? (
                <p className="management-empty">{t("control:categories.noTagsYet")}</p>
              ) : filteredTags.length === 0 ? (
                <p className="management-empty">{t("control:categories.noTagsMatch")}</p>
              ) : (
                <>
                <div className="category-keyword-grid category-tag-grid">
                  {visibleTags.map((tag) => {
                    const existingAlias = aliasByKeyword.get(normalizeKeyword(tag.name));
                    const addedHere = existingAlias?.categoryId === category?.id;
                    const mappedElsewhere = existingAlias && !addedHere;
                    return (
                      <div className={`category-tag-chip${addedHere ? " added" : ""}`} key={tag.name}>
                        <div className="category-tag-copy">
                          <strong title={tag.name}>{tag.name}</strong>
                          <span>{t("control:categories.bookCount", { count: tag.count })}</span>
                        </div>
                        {addedHere ? (
                          <span className="category-tag-status">
                            <Check size={14} /> {t("control:categories.added")}
                          </span>
                        ) : mappedElsewhere ? (
                          <span className="category-tag-status" title={t("control:categories.mappedToOther", { category: existingAlias.categoryName })}>
                            {existingAlias.categoryName}
                          </span>
                        ) : (
                          <Button
                            variant="secondary" compact
                            onClick={() => addTagAsKeyword(tag)}
                            disabled={!category}
                          >
                            <Plus size={14} /> {t("control:ui.add")}
                          </Button>
                        )}
                      </div>
                    );
                  })}
                </div>
                {filteredTags.length > visibleTags.length && (
                  <div className="category-tag-more">
                    <Button
                      variant="secondary" compact
                      onClick={() => setTagLimit((limit) => limit + TAG_PAGE_SIZE)}
                    >
                      {t("control:categories.showMore", { count: filteredTags.length - visibleTags.length })}
                    </Button>
                  </div>
                )}
                </>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
