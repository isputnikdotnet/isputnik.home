import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Camera, RotateCw, Trash2, Upload } from "lucide-react";
import { csrfToken } from "../../api";
import { Button } from "../../shared/Button";
import { Field } from "../../shared/Field";
import { MessageBox } from "../../shared/MessageBox";
import { ToggleSwitch } from "../../shared/ToggleSwitch";
import { pagesToPdf, photoToPage, scanFileName, type QuarterTurns } from "./cameraPdf";

interface Shot {
  id: number;
  photo: Blob;
  turns: QuarterTurns;
  /** A small picture of the page as it will be, for the list. */
  preview: string;
}

let nextShot = 1;

// Pages from the camera: each tap of Take a photo opens the phone's camera for one
// page; the pages are listed in order, each can be turned or taken out, and
// Upload makes them one PDF (cameraPdf.ts) sent like any other upload. On a
// computer the same button picks pictures instead.
export function CameraScan({ endpoint, disabled, onBusyChange, onUploaded }: {
  endpoint: string;
  disabled: boolean;
  onBusyChange: (busy: boolean) => void;
  onUploaded: (response: { uploaded?: number; ids?: string[] }) => void;
}) {
  const { t } = useTranslation();
  const input = useRef<HTMLInputElement>(null);
  const [shots, setShots] = useState<Shot[]>([]);
  const [paper, setPaper] = useState(true);
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // The previews are object URLs: let them go with the page or the window.
  const shotsRef = useRef(shots);
  useEffect(() => { shotsRef.current = shots; }, [shots]);
  useEffect(() => () => { for (const shot of shotsRef.current) URL.revokeObjectURL(shot.preview); }, []);

  const preview = async (photo: Blob, turns: QuarterTurns) => URL.createObjectURL((await photoToPage(photo, turns, false)).jpeg);

  const add = async (files: FileList | null) => {
    setError("");
    for (const photo of Array.from(files ?? [])) {
      try {
        const shot: Shot = { id: nextShot++, photo, turns: 0, preview: await preview(photo, 0) };
        setShots((current) => [...current, shot]);
      } catch {
        setError(t("documents.camera.unreadable", { name: photo.name }));
      }
    }
    if (input.current) input.current.value = "";
  };

  const turn = async (shot: Shot) => {
    const turns = ((shot.turns + 1) % 4) as QuarterTurns;
    const next = await preview(shot.photo, turns);
    URL.revokeObjectURL(shot.preview);
    setShots((current) => current.map((entry) => (entry.id === shot.id ? { ...entry, turns, preview: next } : entry)));
  };

  const remove = (shot: Shot) => {
    URL.revokeObjectURL(shot.preview);
    setShots((current) => current.filter((entry) => entry.id !== shot.id));
  };

  const send = async () => {
    setBusy(true);
    onBusyChange(true);
    setError("");
    try {
      const pages = [];
      for (const shot of shots) pages.push(await photoToPage(shot.photo, shot.turns, paper));
      const form = new FormData();
      form.append("file", await pagesToPdf(pages), scanFileName(title));
      const response = await fetch(endpoint, { method: "POST", body: form, credentials: "include", headers: { "X-CSRF-Token": csrfToken() } });
      const answer = await response.json().catch(() => ({})) as { uploaded?: number; ids?: string[]; error?: string };
      if (!response.ok) throw new Error(answer.error ?? t("documents.camera.failed"));
      onUploaded(answer);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("documents.camera.failed"));
      setBusy(false);
      onBusyChange(false);
    }
  };

  const off = disabled || busy;
  return (
    <div className="dialog-fields camera-scan">
      <p className="muted">{t("documents.camera.note")}</p>
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        capture="environment"
        hidden
        onChange={(event) => void add(event.target.files)}
      />
      {shots.length > 0 && (
        <ol className="camera-scan-pages">
          {shots.map((shot, index) => (
            <li key={shot.id}>
              <img src={shot.preview} alt={t("documents.camera.page", { number: index + 1 })} />
              <span>{t("documents.camera.page", { number: index + 1 })}</span>
              <Button variant="icon" aria-label={t("documents.camera.turn", { number: index + 1 })} title={t("documents.camera.turn", { number: index + 1 })} disabled={off} onClick={() => void turn(shot)}>
                <RotateCw size={16} aria-hidden="true" />
              </Button>
              <Button variant="icon" aria-label={t("documents.camera.remove", { number: index + 1 })} title={t("documents.camera.remove", { number: index + 1 })} disabled={off} onClick={() => remove(shot)}>
                <Trash2 size={16} aria-hidden="true" />
              </Button>
            </li>
          ))}
        </ol>
      )}
      <Button variant="secondary" className="camera-scan-take" disabled={off} onClick={() => input.current?.click()}>
        <Camera size={16} aria-hidden="true" />
        <span>{shots.length === 0 ? t("documents.camera.take") : t("documents.camera.takeNext")}</span>
      </Button>
      {shots.length > 0 && (
        <>
          <ToggleSwitch checked={paper} onChange={setPaper} disabled={off} label={t("documents.camera.paper")} />
          <Field label={t("documents.camera.title")} value={title} onChange={setTitle} required={false} disabled={off} placeholder={t("documents.camera.titlePlaceholder")} />
        </>
      )}
      {error && <MessageBox tone="error" title={t("documents.camera.failedTitle")}>{error}</MessageBox>}
      {shots.length > 0 && (
        <div className="modal-actions">
          <Button variant="primary" disabled={off} onClick={() => void send()}>
            <Upload size={15} aria-hidden="true" />
            <span>{busy ? t("documents.camera.sending") : t("documents.camera.send", { count: shots.length })}</span>
          </Button>
        </div>
      )}
    </div>
  );
}
