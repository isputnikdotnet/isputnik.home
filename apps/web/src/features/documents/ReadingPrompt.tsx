// Reading paused for an untrusted HTTP engine (text/transport.ts): said where the
// papers are, with the one switch that resumes it, instead of a server message
// naming a page to go and find. Trusting stays a choice — it is the same switch as
// Documents › Settings › OCR connection, on the same exact address — and is made
// from the home network only; elsewhere the prompt links to that card.
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronRight } from "lucide-react";
import { api } from "../../api";
import { controlHref, followRoute } from "../../router";
import { MessageBox } from "../../shared/MessageBox";
import { SetupPrompt } from "../../shared/SetupPrompt";

const URL = "/api/library/manage/document-ocr-connection";

interface Connection {
  upstream: string;
  transport: "http" | "https" | "unconfigured" | "invalid";
  allowHttp: boolean;
  here: boolean;
}

/** Reading is paused only for an HTTP engine nobody has trusted. */
export const readingPaused = (connection: Pick<Connection, "transport" | "allowHttp">) =>
  connection.transport === "http" && !connection.allowHttp;

/** Where the switch lives: Documents › Settings › OCR connection. */
export const ocrConnectionHref = () => `${controlHref("documentSettings")}#document-ocr-connection`;

/** Whether reading is paused for an untrusted HTTP engine; null while unknown or
 *  when it could not be read. Read again whenever `key` changes (a new address). */
export function useReadingPaused(key: unknown = null): boolean | null {
  const [paused, setPaused] = useState<boolean | null>(null);
  useEffect(() => {
    let live = true;
    api<Connection>(URL)
      .then((payload) => { if (live) setPaused(readingPaused(payload)); })
      .catch(() => { if (live) setPaused(null); });
    return () => { live = false; };
  }, [key]);
  return paused;
}

/** On the faces container's Pairing page, where its address is set: an HTTP
 *  address pauses Documents' reading until someone trusts it, and a new address
 *  ends the old trust. Said here only when Documents has a library; the choice
 *  itself stays with Documents. */
export function PairingReadingNote({ upstream }: { upstream: string | null }) {
  const { t } = useTranslation();
  const paused = useReadingPaused(upstream);
  const [inUse, setInUse] = useState(false);
  useEffect(() => {
    let live = true;
    api<{ libraries: unknown[] }>("/api/library/document-libraries?manage=1")
      .then((payload) => { if (live) setInUse(payload.libraries.length > 0); })
      .catch(() => { if (live) setInUse(false); });
    return () => { live = false; };
  }, []);
  if (!paused || !inUse) return null;
  const href = ocrConnectionHref();
  return (
    <MessageBox
      tone="info"
      title={t("documents.readingNote.title")}
      action={(
        <a href={href} className="secondary-button compact-button" onClick={(event) => followRoute(event, href)}>
          {t("documents.readingPrompt.settings")}
          <ChevronRight size={15} aria-hidden="true" />
        </a>
      )}
    >
      {t("documents.readingNote.body")}
    </MessageBox>
  );
}

export function ReadingPrompt() {
  const { t } = useTranslation();
  const [connection, setConnection] = useState<Connection | null>(null);

  useEffect(() => {
    let live = true;
    api<Connection>(URL)
      .then((payload) => { if (live) setConnection(payload); })
      .catch(() => { /* unknown: say nothing */ });
    return () => { live = false; };
  }, []);

  if (!connection || !readingPaused(connection)) return null;

  const common = {
    reminderKey: "documentsReading",
    title: t("documents.readingPrompt.title"),
    actionLabel: connection.here ? t("documents.readingPrompt.action") : t("documents.readingPrompt.settings")
  };
  const body = t("documents.readingPrompt.body");

  if (!connection.here) {
    return <SetupPrompt {...common} href={ocrConnectionHref()}>{body}</SetupPrompt>;
  }
  return (
    <SetupPrompt
      {...common}
      busyLabel={t("documents.readingPrompt.busy")}
      errorTitle={t("documents.readingPrompt.failed")}
      onAction={async () => {
        setConnection(await api<Connection>(URL, { method: "PUT", body: JSON.stringify({ upstream: connection.upstream, allowHttp: true }) }));
      }}
    >
      {body}
    </SetupPrompt>
  );
}
