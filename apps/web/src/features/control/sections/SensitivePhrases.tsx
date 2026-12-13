import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Plus, TextSearch } from "lucide-react";
import { api } from "../../../api";
import { AddRow, CommandRow, GroupedList, InfoRow, InputRow, PickerRow } from "../../../shared/GroupedList";
import { MessageBox } from "../../../shared/MessageBox";
import { Modal } from "../../../shared/Modal";
import { Button } from "../../../shared/Button";
import { SENSITIVE_PAPERS, type SensitivePaper } from "../../documents/types";

interface Phrase { paper: SensitivePaper; phrase: string }
interface PhrasesDto { phrases: Phrase[]; builtIn: Record<SensitivePaper, string[]> }

/** Applications › Documents › Overview: the household's own phrases that name a
 *  sensitive paper ("Form W-2" → a W-2), beside the built-in titles. One row
 *  saying how many, and Change opening the list. Saved as it changes. */
export function SensitivePhrasesRow() {
  const { t } = useTranslation(["control", "common"]);
  const [data, setData] = useState<PhrasesDto | null>(null);
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [phrase, setPhrase] = useState("");
  const [paper, setPaper] = useState<SensitivePaper>("w2");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    api<PhrasesDto>("/api/library/document-sensitive/phrases")
      .then((answer) => { if (active) setData(answer); })
      .catch(() => { if (active) setData(null); });
    return () => { active = false; };
  }, []);

  if (!data) return null;

  const save = async (phrases: Phrase[]) => {
    setSaving(true);
    setError("");
    try {
      setData(await api<PhrasesDto>("/api/library/document-sensitive/phrases", { method: "PUT", body: JSON.stringify({ phrases }) }));
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : t("control:appSetup.documents.phrasesFailed"));
      return false;
    } finally {
      setSaving(false);
    }
  };

  const add = async () => {
    if (phrase.trim().length < 3) {
      setError(t("control:appSetup.documents.phrasesShort"));
      return;
    }
    if (await save([...data.phrases, { paper, phrase: phrase.trim() }])) {
      setPhrase("");
      setAdding(false);
    }
  };

  const paperName = (id: SensitivePaper) => t(`common:documents.sensitive.paperName.${id}`);

  return (
    <>
      <CommandRow
        icon={<TextSearch size={17} />}
        label={t("control:appSetup.documents.phrasesTitle")}
        sub={data.phrases.length === 0
          ? t("control:appSetup.documents.phrasesNone")
          : t("control:appSetup.documents.phrasesSome", { count: data.phrases.length })}
        value={t("control:appSetup.documents.phrasesChange")}
        onClick={() => setOpen(true)}
      />
      {open && (
        <Modal title={t("control:appSetup.documents.phrasesDialog")} busy={saving} onClose={() => setOpen(false)}>
          <p className="muted">{t("control:appSetup.documents.phrasesIntro")}</p>
          {error && <MessageBox tone="error" title={t("control:appSetup.documents.phrasesFailed")}>{error}</MessageBox>}
          <GroupedList>
            <AddRow icon={<Plus size={17} />} label={t("control:appSetup.documents.phrasesAdd")} onClick={() => setAdding(true)} />
            {adding && (
              <>
                <InputRow label={t("control:appSetup.documents.phrasesPhrase")} value={phrase} disabled={saving} onChange={setPhrase} onCommit={() => undefined} wide />
                <PickerRow
                  label={t("control:appSetup.documents.phrasesPaper")}
                  value={paper}
                  disabled={saving}
                  options={SENSITIVE_PAPERS.map((id) => ({ value: id, label: paperName(id) }))}
                  onChange={(next) => setPaper(next as SensitivePaper)}
                />
                <div className="modal-actions">
                  <Button variant="secondary" compact disabled={saving} onClick={() => { setAdding(false); setError(""); }}>{t("common:common.cancel")}</Button>
                  <Button variant="primary" compact disabled={saving} onClick={() => void add()}>{t("control:appSetup.documents.phrasesAdd")}</Button>
                </div>
              </>
            )}
            {data.phrases.map((entry) => (
              <CommandRow
                key={entry.phrase}
                label={entry.phrase}
                sub={paperName(entry.paper)}
                value={t("control:appSetup.documents.phrasesRemoveButton")}
                disabled={saving}
                onClick={() => void save(data.phrases.filter((other) => other.phrase !== entry.phrase))}
              />
            ))}
          </GroupedList>
          <GroupedList title={t("control:appSetup.documents.phrasesBuiltInTitle")}>
            {SENSITIVE_PAPERS.map((id) => (
              <InfoRow key={id} label={paperName(id)} sub={t("control:appSetup.documents.phrasesBuiltIn", { titles: (data.builtIn[id] ?? []).join(", ") })} />
            ))}
          </GroupedList>
          <div className="modal-actions">
            <Button variant="primary" disabled={saving} onClick={() => setOpen(false)}>{t("control:appSetup.documents.phrasesDone")}</Button>
          </div>
        </Modal>
      )}
    </>
  );
}
