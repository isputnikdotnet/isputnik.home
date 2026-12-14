import { useCallback, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../../api";
import { ConfirmDialog } from "../../shared/ConfirmDialog";

// Before sharing (docs/sensitive-info-plan.md, P3): photos that look like a
// passport, a bank card and so on, by a CHECKED finding, are named before they
// are shared — "Share anyway" or Cancel. It never blocks: warn only (owner,
// 2026-12-12). Nothing is asked when none look sensitive, the check is off, or
// the answer could not be had: a share must never fail for this.

/** Who will see what is shared, for the dialog's words. */
export type ShareAudience = "link" | "people" | "album";

export interface ShareWarningRequest {
  itemIds?: string[];
  albumId?: string;
  /** Adding to this album: asked only when the album is shared. */
  intoAlbumId?: string;
  audience: ShareAudience;
  /** A single photo's name, for "Share “IMG_2041”?". */
  name?: string;
}

interface Answer { count: number; kinds: { kind: string; count: number }[] }

export function useShareWarning(): { confirmShare: (request: ShareWarningRequest) => Promise<boolean>; shareWarning: ReactNode } {
  const { t } = useTranslation();
  const [asking, setAsking] = useState<{ request: ShareWarningRequest; answer: Answer } | null>(null);
  const settle = useRef<((go: boolean) => void) | null>(null);

  const confirmShare = useCallback(async (request: ShareWarningRequest) => {
    let answer: Answer;
    try {
      answer = await api<Answer>("/api/library/gallery/sensitive/before-share", {
        method: "POST",
        body: JSON.stringify({ itemIds: request.itemIds ?? [], albumId: request.albumId, intoAlbumId: request.intoAlbumId })
      });
    } catch {
      return true;
    }
    // Anything but a count above nought, with its kinds, shares without asking.
    if (!answer || typeof answer.count !== "number" || answer.count <= 0 || !Array.isArray(answer.kinds) || answer.kinds.length === 0) return true;
    return new Promise<boolean>((resolve) => {
      settle.current = resolve;
      setAsking({ request, answer });
    });
  }, []);

  const finish = (go: boolean) => {
    settle.current?.(go);
    settle.current = null;
    setAsking(null);
  };

  let shareWarning: ReactNode = null;
  if (asking) {
    const { request, answer } = asking;
    const kinds = answer.kinds.map((entry) => t("share.sensitive.kind", { kind: t(`documents.sensitive.kind.${entry.kind}` as "documents.sensitive.kind.identity"), count: entry.count })).join(", ");
    const one = answer.count === 1 && (request.itemIds?.length ?? 0) === 1 && !request.albumId;
    shareWarning = (
      <ConfirmDialog
        title={one && request.name ? t("share.sensitive.titleOne", { name: request.name }) : t("share.sensitive.title")}
        confirmLabel={t("share.sensitive.confirm")}
        danger
        rich
        onConfirm={() => finish(true)}
        onCancel={() => finish(false)}
      >
        <p>
          {one
            ? t("share.sensitive.bodyOne", { kind: t(`documents.sensitive.kind.${answer.kinds[0].kind}` as "documents.sensitive.kind.identity") })
            : t("share.sensitive.bodyMany", { count: answer.count, kinds })}
          {" "}
          {t(`share.sensitive.audience.${request.audience}`, { count: answer.count })}
        </p>
        <p className="muted">{t("share.sensitive.hint", { dismiss: t("documents.sensitive.dismiss") })}</p>
      </ConfirmDialog>
    );
  }
  return { confirmShare, shareWarning };
}
