import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../../../api";
import { GroupedList, InfoRow, ToggleRow } from "../../../shared/GroupedList";
import { MessageBox } from "../../../shared/MessageBox";

interface Connection {
  upstream: string;
  transport: "http" | "https" | "unconfigured" | "invalid";
  allowHttp: boolean;
  here: boolean;
}
const URL = "/api/library/manage/document-ocr-connection";

export function DocumentOcrConnectionCard() {
  const { t } = useTranslation(["common", "control"]);
  const [data, setData] = useState<Connection | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    api<Connection>(URL).then((answer) => { if (live) setData(answer); })
      .catch((err) => { if (live) setError(err instanceof Error ? err.message : t("control:documentOcr.loadFailed")); });
    return () => { live = false; };
  }, [t]);

  const save = async (allowHttp: boolean) => {
    if (!data) return;
    setBusy(true);
    setError("");
    try {
      setData(await api<Connection>(URL, { method: "PUT", body: JSON.stringify({ upstream: data.upstream, allowHttp }) }));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("common:errors.unableToSave"));
    } finally { setBusy(false); }
  };

  return (
    <GroupedList id="document-ocr-connection" title={t("control:documentOcr.title")} note={t("control:documentOcr.note")}>
      {error && <MessageBox tone="error" title={t("control:documentOcr.errorTitle")}>{error}</MessageBox>}
      <InfoRow label={t("control:documentOcr.address")} value={data?.upstream || "—"} />
      {data && <InfoRow label={t("control:documentOcr.connection")} sub={t(`control:documentOcr.state.${data.transport}`)} />}
      {data?.transport === "http" && (
        <ToggleRow label={busy ? t("control:documentOcr.saving") : t("control:documentOcr.allowHttp")}
          sub={t("control:documentOcr.httpHelp")} checked={data.allowHttp} disabled={busy || !data.here}
          onChange={(next) => { void save(next); }} />
      )}
      {data && !data.here && <InfoRow label={t("control:documentOcr.homeOnly")} />}
    </GroupedList>
  );
}
