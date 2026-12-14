import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../../api";
import { Button } from "../../shared/Button";
import { MessageBox } from "../../shared/MessageBox";
import { SendToDocumentsModal, type SendPlaces } from "./SendToDocumentsModal";
import type { GalleryAsset } from "./types";
import type { GalleryAssetChange } from "./GalleryLightbox";

// A photo that looks like a sensitive paper (docs/sensitive-info-plan.md, P2), in
// the lightbox's panel: what it looks like, Send to Documents (where an encrypted
// library keeps papers sealed) and "Not sensitive". It only suggests; nothing
// happens unless someone chooses. Shown only when the photo's row says so, so the
// rest of the timeline asks the server nothing.
export function SensitivePhotoNotice({ asset, onChanged }: { asset: GalleryAsset; onChanged: (change: GalleryAssetChange) => void }) {
  const { t } = useTranslation(["common", "gallery"]);
  const found = asset.sensitive ?? [];
  // Who may say "Not sensitive", and where this person may send it: both asked
  // only for a photo that looks sensitive.
  const [canDismiss, setCanDismiss] = useState(false);
  const [places, setPlaces] = useState<SendPlaces | null>(null);
  const canSend = places !== null;
  const [sending, setSending] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [dismissed, setDismissed] = useState<string | null>(null);
  const flagged = found.length > 0;

  useEffect(() => {
    setError("");
    setCanDismiss(false);
    if (!flagged) return;
    let live = true;
    api<{ asset: GalleryAsset }>(`/api/library/gallery/assets/${encodeURIComponent(asset.id)}`)
      .then((answer) => { if (live) setCanDismiss(answer.asset.canDismissSensitive === true); })
      .catch(() => { /* not offered */ });
    api<SendPlaces>("/api/library/document-tray/from-gallery")
      .then((answer) => { if (live) setPlaces(answer.available ? answer : null); })
      .catch(() => { /* not offered */ });
    return () => { live = false; };
  }, [asset.id, flagged]);

  if (!flagged || dismissed === asset.id) return null;
  const kinds = found.map((finding) => t(`common:documents.sensitive.kind.${finding.kind}` as "common:documents.sensitive.kind.identity", { defaultValue: finding.kind }));

  const dismiss = async () => {
    setBusy(true);
    setError("");
    try {
      await api(`/api/library/gallery/assets/${encodeURIComponent(asset.id)}/not-sensitive`, { method: "POST", body: "{}" });
      setDismissed(asset.id);
      onChanged({ kind: "asset", id: asset.id });
    } catch (err) {
      setError(err instanceof Error ? err.message : t("common:documents.sensitive.dismissFailed"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <MessageBox
        tone="warning"
        title={t("common:documents.sensitive.viewTitle", { kind: kinds[0] })}
        action={(canSend || canDismiss) ? (
          <>
            {canSend && <Button variant="primary" compact onClick={() => setSending(true)} disabled={busy}>{t("gallery:sensitive.send")}</Button>}
            {canDismiss && <Button variant="secondary" compact onClick={() => void dismiss()} disabled={busy}>{busy ? t("common:documents.sensitive.dismissing") : t("common:documents.sensitive.dismiss")}</Button>}
          </>
        ) : undefined}
      >
        {kinds.length > 1 ? `${t("common:documents.sensitive.alsoLooksLike", { kinds: kinds.slice(1).join(", ") })} ` : ""}
        {t("gallery:sensitive.body")}
      </MessageBox>
      {error && <MessageBox tone="error" title={t("common:documents.sensitive.dismissFailed")}>{error}</MessageBox>}
      {sending && places && (
        <SendToDocumentsModal
          photoIds={[asset.id]}
          leftOut={0}
          places={places}
          preferEncrypted
          onClose={() => setSending(false)}
          onSent={(result) => {
            setSending(false);
            // Gone to Gallery's Recycle Bin, or kept here with a copy in Documents.
            onChanged(result.moved > 0 ? { kind: "deleted", id: asset.id } : { kind: "asset", id: asset.id });
          }}
        />
      )}
    </>
  );
}
