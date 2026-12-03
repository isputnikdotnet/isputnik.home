import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Trash2 } from "lucide-react";
import { api } from "../../../api";
import { Button } from "../../../shared/Button";
import { CommandRow, GroupedList } from "../../../shared/GroupedList";
import { MessageBox } from "../../../shared/MessageBox";
import { Modal } from "../../../shared/Modal";
import { SegmentedControl } from "../../../shared/SegmentedControl";

interface BinSettings {
  days: number;
  choices: number[];
}

const BIN_URL = "/api/library/document-bin/settings";

// Documents › Settings › Recycle bin and retention (docs/documents-plan.md, L2/L3):
// how long a deleted document waits before it goes for good. One row saying the
// value; Change opens the choices.
export function DocumentLifecycleCard() {
  const { t } = useTranslation(["common", "control"]);
  const [bin, setBin] = useState<BinSettings | null>(null);
  const [error, setError] = useState("");
  const [choosing, setChoosing] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<BinSettings>(BIN_URL)
      .then(setBin)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : t("control:documentLifecycle.loadFailed")));
  }, [t]);

  const save = async () => {
    if (choosing === null) return;
    setBusy(true);
    setError("");
    try {
      setBin(await api<BinSettings>(BIN_URL, { method: "PUT", body: JSON.stringify({ days: choosing }) }));
      setChoosing(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("common:errors.unableToSave"));
    } finally {
      setBusy(false);
    }
  };

  const daysLabel = (days: number) => t("control:documentLifecycle.days", { count: days });

  return (
    <>
      {error && choosing === null && <MessageBox tone="error" title={t("control:documentLifecycle.loadFailed")}>{error}</MessageBox>}
      <GroupedList id="document-lifecycle" title={t("control:documentLifecycle.title")} note={t("control:documentLifecycle.note")}>
        <CommandRow
          icon={<Trash2 size={17} />}
          label={t("control:documentLifecycle.binLabel")}
          sub={t("control:documentLifecycle.binSub")}
          value={bin ? daysLabel(bin.days) : "—"}
          disabled={!bin}
          onClick={() => { setError(""); setChoosing(bin?.days ?? 30); }}
        />
      </GroupedList>

      {choosing !== null && bin && (
        <Modal
          variant="card"
          title={t("control:documentLifecycle.binLabel")}
          busy={busy}
          onClose={() => setChoosing(null)}
          onSubmit={(event) => { event.preventDefault(); void save(); }}
        >
          <SegmentedControl
            label={t("control:documentLifecycle.binLabel")}
            value={String(choosing)}
            options={bin.choices.map((days) => ({ value: String(days), label: daysLabel(days) }))}
            onChange={(value) => setChoosing(Number(value))}
            disabled={busy}
          />
          <p className="muted">{t("control:documentLifecycle.binHelp")}</p>
          {error && <MessageBox tone="error" title={t("common:errors.unableToSave")}>{error}</MessageBox>}
          <div className="modal-actions">
            <Button variant="secondary" disabled={busy} onClick={() => setChoosing(null)}>{t("common:common.cancel")}</Button>
            <Button variant="primary" type="submit" disabled={busy || choosing === bin.days}>
              {busy ? t("control:documentLifecycle.saving") : t("control:documentLifecycle.save")}
            </Button>
          </div>
        </Modal>
      )}
    </>
  );
}
