import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { LockOpen, UserRound, UsersRound } from "lucide-react";
import { ApiError, api } from "../../../api";
import { Button } from "../../../shared/Button";
import { ConfirmDialog } from "../../../shared/ConfirmDialog";
import { Field } from "../../../shared/Field";
import { GroupedList, InfoRow, NavRow } from "../../../shared/GroupedList";
import { MessageBox } from "../../../shared/MessageBox";
import { Modal } from "../../../shared/Modal";
import { controlHref } from "../../../router";
import { ControlSectionHead } from "../ControlSectionHead";

interface Correspondent {
  key: string;
  name: string;
  documents: number;
  /** Other spellings that count as this name (filing). */
  words: string[];
}

interface Answer { correspondents: Correspondent[]; taken?: string[] }

/** Match words as typed: comma- or line-separated, blanks and repeats dropped. */
const splitWords = (text: string) => [...new Set(text.split(/[,\n]/).map((word) => word.replace(/\s+/g, " ").trim()).filter(Boolean))];

const URL = "/api/library/manage/document-correspondents";

// Documents › Correspondents: who papers are from — a bank, a clinic, a tax
// office — as typed on documents, so that spellings that drifted apart can be
// put right in one go. A row opens the name: rename it (to a name already in
// use, which merges the two) or take it off its documents. Over the libraries
// this administrator may edit; names are as private as the documents, so they
// are only listed while documents are unlocked.
export function DocumentCorrespondentsSection() {
  const { t } = useTranslation(["common", "control"]);
  const [list, setList] = useState<Correspondent[] | null>(null);
  const [error, setError] = useState("");
  const [locked, setLocked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [dialogError, setDialogError] = useState("");
  const [open, setOpen] = useState<Correspondent | null>(null);
  const [removing, setRemoving] = useState<Correspondent | null>(null);
  const [name, setName] = useState("");
  const [words, setWords] = useState("");
  const [taken, setTaken] = useState<string[]>([]);

  const load = useCallback(() => {
    api<{ correspondents: Correspondent[] }>(URL)
      .then((answer) => { setList(answer.correspondents); setError(""); setLocked(false); })
      .catch((err: unknown) => {
        if (err instanceof ApiError && err.status === 423) { setLocked(true); return; }
        setError(err instanceof Error ? err.message : t("control:documentCorrespondents.loadFailed"));
      });
  }, [t]);
  useEffect(load, [load]);

  const run = async (work: () => Promise<Answer>) => {
    setBusy(true);
    setDialogError("");
    try {
      const answer = await work();
      setList(answer.correspondents);
      setTaken(answer.taken ?? []);
      setOpen(null);
      setRemoving(null);
    } catch (err) {
      setDialogError(err instanceof Error ? err.message : t("common:errors.unableToSave"));
    } finally {
      setBusy(false);
    }
  };

  const trimmed = name.replace(/\s+/g, " ").trim();
  // Renaming to a name already in use (other than itself) merges the two.
  const mergeInto = open && list?.find((entry) => entry.key !== open.key && entry.name.toLowerCase() === trimmed.toLowerCase());
  const wordList = splitWords(words);
  const wordsChanged = open !== null && wordList.join("|") !== open.words.join("|");
  const renamed = open !== null && trimmed !== "" && trimmed !== open.name;
  // The words first, under the name they belong to now; a rename then carries them.
  const save = async (entry: Correspondent): Promise<Answer> => {
    let answer: Answer = { correspondents: list ?? [] };
    if (wordsChanged) answer = await api<Answer>(`${URL}/words`, { method: "POST", body: JSON.stringify({ key: entry.key, name: entry.name, words: wordList }) });
    if (renamed) answer = { ...await api<Answer>(`${URL}/rename`, { method: "POST", body: JSON.stringify({ key: entry.key, name: trimmed }) }), taken: answer.taken };
    return answer;
  };
  const unlockHref = `${controlHref("documentSettings")}#document-encryption`;

  return (
    <>
      <ControlSectionHead section="documentCorrespondents" icon={<UsersRound size={30} />} iconClassName="gold" description={t("control:documentCorrespondents.headDescription")} />
      {error && <MessageBox tone="error" title={t("control:documentCorrespondents.loadFailedTitle")}>{error}</MessageBox>}
      {locked && (
        <MessageBox
          tone="warning"
          title={t("control:documentCorrespondents.lockedTitle")}
          action={<a className="secondary-button compact" href={unlockHref}><LockOpen size={15} aria-hidden="true" /><span>{t("control:documentCorrespondents.unlock")}</span></a>}
        >
          {t("control:documentCorrespondents.lockedBody")}
        </MessageBox>
      )}

      {taken.length > 0 && (
        <MessageBox tone="warning" title={t("control:documentCorrespondents.wordsTakenTitle")}>
          {t("control:documentCorrespondents.wordsTaken", { words: taken.join(", ") })}
        </MessageBox>
      )}
      {list && (
        <GroupedList id="document-correspondents" title={t("control:documentCorrespondents.listTitle")} note={t("control:documentCorrespondents.listNote")}>
          {list.length === 0 && <InfoRow label={t("control:documentCorrespondents.empty")} />}
          {list.map((entry) => (
            <NavRow
              key={entry.key}
              icon={<UserRound size={17} />}
              label={entry.name}
              sub={entry.words.length > 0 ? t("control:documentCorrespondents.wordsCount", { count: entry.words.length }) : undefined}
              value={t("control:documentCorrespondents.count", { count: entry.documents })}
              onClick={() => { setName(entry.name); setWords(entry.words.join(", ")); setTaken([]); setDialogError(""); setOpen(entry); }}
            />
          ))}
        </GroupedList>
      )}

      {open && !removing && (
        <Modal
          variant="card"
          title={open.name}
          subtitle={t("control:documentCorrespondents.count", { count: open.documents })}
          busy={busy}
          onClose={() => setOpen(null)}
          onSubmit={(event) => {
            event.preventDefault();
            void run(() => save(open));
          }}
        >
          <div className="dialog-fields">
          <Field label={t("control:documentCorrespondents.nameLabel")} value={name} onChange={setName} />
          <Field
            label={t("control:documentCorrespondents.wordsLabel")}
            value={words}
            onChange={setWords}
            required={false}
            placeholder={t("control:documentCorrespondents.wordsPlaceholder")}
          />
          <p className="muted">{t("control:documentCorrespondents.wordsNote")}</p>
          </div>
          {mergeInto && (
            <MessageBox tone="info" title={t("control:documentCorrespondents.mergeTitle")}>
              {t("control:documentCorrespondents.mergeBody", { name: mergeInto.name, count: mergeInto.documents })}
            </MessageBox>
          )}
          {dialogError && <MessageBox tone="error" title={t("common:errors.unableToSave")}>{dialogError}</MessageBox>}
          <div className="modal-actions">
            <Button variant="text" danger disabled={busy} onClick={() => { setDialogError(""); setRemoving(open); }}>{t("control:documentCorrespondents.remove")}</Button>
            <Button variant="secondary" disabled={busy} onClick={() => setOpen(null)}>{t("common:common.cancel")}</Button>
            <Button variant="primary" type="submit" disabled={busy || trimmed === "" || (!renamed && !wordsChanged)}>
              {busy ? t("control:documentCorrespondents.saving") : mergeInto ? t("control:documentCorrespondents.merge") : renamed ? t("control:documentCorrespondents.save") : t("control:documentCorrespondents.saveWords")}
            </Button>
          </div>
        </Modal>
      )}

      {removing && (
        <ConfirmDialog
          title={t("control:documentCorrespondents.removeTitle", { name: removing.name })}
          confirmLabel={t("control:documentCorrespondents.removeConfirm")}
          busyLabel={t("control:documentCorrespondents.removing")}
          danger
          busy={busy}
          error={dialogError}
          onConfirm={() => void run(() => api<Answer>(`${URL}/remove`, { method: "POST", body: JSON.stringify({ key: removing.key }) }))}
          onCancel={() => setRemoving(null)}
        >
          {t("control:documentCorrespondents.removeBody", { count: removing.documents })}
        </ConfirmDialog>
      )}
    </>
  );
}
