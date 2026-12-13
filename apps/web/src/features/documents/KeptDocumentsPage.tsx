import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronRight, Lock, Share2, Smartphone, Trash2 } from "lucide-react";
import { DashboardShell } from "../../app/DashboardShell";
import { Button } from "../../shared/Button";
import { MessageBox } from "../../shared/MessageBox";
import { followRoute, navigate } from "../../router";
import { unlockedKey } from "../../offline/document-pin";
import { deleteCopies, getStoredCopy, readCopy, type DocumentCopyMeta } from "../../offline/document-store";
import { KEPT_HREF, KeptDocumentsList, PinDialog } from "./KeptDocuments";

// Documents kept on this device (docs/offline-documents-plan.md): the list, and
// one copy opened. Nothing here needs the network: it is precached with the
// shell (vite.config.ts, OFFLINE_ROOTS), and reads only this device's storage.

export function KeptDocumentsPage({ id }: { id?: string }) {
  const { t } = useTranslation();
  return (
    <DashboardShell active="documents">
      <section className="audiobook-main-page documents-page kept-documents-page">
        <header className="document-page-head">
          <nav className="document-crumbs" aria-label={t("documents.page.where")}>
            <a href="/documents" onClick={(event) => followRoute(event, "/documents")}>{t("nav.documents")}</a>
            <ChevronRight size={14} aria-hidden="true" />
            {id
              ? <a href={KEPT_HREF} onClick={(event) => followRoute(event, KEPT_HREF)}>{t("documents.offline.onDevice")}</a>
              : <span>{t("documents.offline.onDevice")}</span>}
          </nav>
          {!id && <h1>{t("documents.offline.onDevice")}</h1>}
        </header>
        {id ? <KeptDocumentViewer id={id} /> : <KeptDocumentsHome />}
      </section>
    </DashboardShell>
  );
}

function KeptDocumentsHome() {
  const { t } = useTranslation();
  const [count, setCount] = useState<number | null>(null);
  return (
    <>
      <p className="muted">{t("documents.offline.pageBody")}</p>
      <KeptDocumentsList onCount={(found) => setCount(found)} />
      {count === null || count === 0 ? (
        <div className="empty-state library-empty">
          <Smartphone size={48} aria-hidden="true" />
          <p className="muted">{t("documents.offline.list.empty")}</p>
        </div>
      ) : null}
    </>
  );
}

/** Hands the file to another app (Files, Books, Print), or saves it where sharing files is not offered. */
async function openIn(file: Blob, meta: DocumentCopyMeta): Promise<void> {
  const named = new File([file], meta.fileName, { type: meta.mime });
  if (typeof navigator.canShare === "function" && navigator.canShare({ files: [named] })) {
    try {
      await navigator.share({ files: [named], title: meta.title });
    } catch {
      // Closed without choosing: nothing to do.
    }
    return;
  }
  const url = URL.createObjectURL(named);
  const link = document.createElement("a");
  link.href = url;
  link.download = meta.fileName;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

function KeptDocumentViewer({ id }: { id: string }) {
  const { t, i18n } = useTranslation();
  const [state, setState] = useState<"loading" | "locked" | "missing" | "ready">("loading");
  const [opened, setOpened] = useState<{ meta: DocumentCopyMeta; file: Blob; pages: Blob[] } | null>(null);
  const [keepUntil, setKeepUntil] = useState<string | null>(null);
  const [text, setText] = useState<string | null>(null);
  const [askPin, setAskPin] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    void (async () => {
      const stored = await getStoredCopy(id);
      if (!live) return;
      if (!stored) { setState("missing"); return; }
      setKeepUntil(stored.keepUntil);
      const key = stored.sealed ? unlockedKey() : null;
      if (stored.sealed && !key) { setState("locked"); setAskPin(true); return; }
      const read = await readCopy(id, key);
      if (!live) return;
      if (!read) { setState("missing"); return; }
      setOpened(read);
      setState("ready");
      if (read.meta.format === "text") setText(await read.file.text());
    })();
    return () => { live = false; };
  }, [id, attempt]);

  const urls = useMemo(() => (opened ? opened.pages.map((page) => URL.createObjectURL(page)) : []), [opened]);
  useEffect(() => () => urls.forEach((url) => URL.revokeObjectURL(url)), [urls]);

  const remove = async () => {
    await deleteCopies([id]).catch(() => undefined);
    navigate(KEPT_HREF);
  };

  if (state === "missing") return <MessageBox tone="info" title={t("documents.offline.viewer.missingTitle")}>{t("documents.offline.viewer.missing")}</MessageBox>;
  if (state === "locked") {
    return (
      <>
        <MessageBox
          tone="info"
          title={t("documents.offline.viewer.lockedTitle")}
          action={<Button variant="primary" compact onClick={() => setAskPin(true)}><Lock size={15} aria-hidden="true" /> {t("documents.offline.pin.unlock")}</Button>}
        >
          {t("documents.offline.viewer.locked")}
        </MessageBox>
        {askPin && <PinDialog onClose={() => setAskPin(false)} onKey={() => { setAskPin(false); setAttempt((n) => n + 1); }} onWiped={() => setState("missing")} />}
      </>
    );
  }
  if (state === "loading" || !opened) return <p className="status">{t("documents.opening")}</p>;

  const { meta } = opened;
  const date = (value: string) => {
    const [year, month, day] = value.split("-").map(Number);
    return new Date(year, month - 1, day).toLocaleDateString(i18n.language, { day: "numeric", month: "short", year: "numeric" });
  };
  const facts = [
    meta.category,
    meta.libraryName,
    meta.expiresOn ? t("documents.offline.viewer.validUntil", { date: date(meta.expiresOn) }) : null,
    keepUntil ? t("documents.offline.list.until", { date: date(keepUntil) }) : t("documents.offline.list.untilRemoved")
  ].filter(Boolean);

  return (
    <div className="kept-document">
      <div className="kept-document-head">
        <div>
          <h1>{meta.title}</h1>
          <p className="muted">{facts.join(" · ")}</p>
        </div>
        <div className="kept-document-actions">
          <Button variant="secondary" onClick={() => void openIn(opened.file, meta)}>
            <Share2 size={16} aria-hidden="true" /> {t("documents.offline.viewer.openIn")}
          </Button>
          <Button variant="icon" danger aria-label={t("documents.offline.remove")} title={t("documents.offline.remove")} onClick={() => void remove()}>
            <Trash2 size={16} />
          </Button>
        </div>
      </div>
      {text !== null && <pre className="kept-document-text">{text}</pre>}
      {text === null && urls.length === 0 && (
        <MessageBox tone="info" title={t("documents.offline.viewer.noPicturesTitle")}>{t("documents.offline.noPictures")}</MessageBox>
      )}
      <div className="kept-document-pages">
        {urls.map((url, index) => (
          <img key={url} src={url} alt={urls.length > 1 ? t("documents.offline.viewer.page", { page: index + 1, title: meta.title }) : meta.title} />
        ))}
      </div>
    </div>
  );
}
