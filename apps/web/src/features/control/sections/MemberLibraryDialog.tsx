import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { FolderPlus, HardDrive, UserRound } from "lucide-react";
import { api } from "../../../api";
import { Button } from "../../../shared/Button";
import { Field } from "../../../shared/Field";
import { MessageBox } from "../../../shared/MessageBox";
import { Modal } from "../../../shared/Modal";
import { SelectField } from "../../../shared/SelectField";
import { ToggleSwitch } from "../../../shared/ToggleSwitch";
import type { StorageRoot } from "../types";

export interface MemberLibraryMade {
  id: string;
  name: string;
  member: string;
}

interface Member { id: string; displayName: string; isActive?: boolean }

// A document library for a member, in one step (docs/documents-plan.md, "A library
// for a member"): a new folder of their own in a storage container, a private
// library they own, home network only, encrypted when encryption is open. The
// administrator who makes it gets no role on it, and the window says so.
export function MemberLibraryDialog({ onClose, onMade }: { onClose: () => void; onMade: (made: MemberLibraryMade) => void }) {
  const { t } = useTranslation(["control", "common"]);
  const [members, setMembers] = useState<Member[] | null>(null);
  const [roots, setRoots] = useState<StorageRoot[] | null>(null);
  const [encryptionOpen, setEncryptionOpen] = useState(false);
  const [userId, setUserId] = useState("");
  const [name, setName] = useState("");
  const [named, setNamed] = useState(false);
  const [rootId, setRootId] = useState("");
  const [folder, setFolder] = useState("Documents");
  const [encrypted, setEncrypted] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    void Promise.all([
      api<{ users: Member[] }>("/api/users"),
      api<{ roots: StorageRoot[] }>("/api/storage/roots"),
      api<{ place: { storageRootId: string | null; folder: string }; encryption: boolean }>("/api/library/document-libraries/for-member")
    ]).then(([users, storage, start]) => {
      if (!active) return;
      setMembers(users.users.filter((user) => user.isActive !== false));
      setRoots(storage.roots);
      const remembered = storage.roots.find((root) => root.id === start.place.storageRootId);
      setRootId((remembered ?? storage.roots[0])?.id ?? "");
      setFolder(start.place.folder);
      setEncryptionOpen(start.encryption);
      setEncrypted(start.encryption);
    }).catch((err) => {
      if (!active) return;
      setError(err instanceof Error ? err.message : t("control:appSetup.documents.memberLibFailed"));
      setMembers([]);
      setRoots([]);
    });
    return () => { active = false; };
  }, [t]);

  const member = members?.find((entry) => entry.id === userId);
  const root = roots?.find((entry) => entry.id === rootId);
  // The name follows the member until someone types one.
  const chooseMember = (id: string) => {
    setUserId(id);
    const chosen = members?.find((entry) => entry.id === id);
    if (!named) setName(chosen ? t("control:appSetup.documents.memberLibNameDefault", { name: chosen.displayName }) : "");
  };
  const where = root && member ? [root.path, folder.trim(), member.displayName].filter(Boolean).join("/") : "";

  const create = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!member || !root || name.trim().length < 2) return;
    setBusy(true);
    setError("");
    try {
      const answer = await api<{ library: { id: string; name: string } }>("/api/library/document-libraries/for-member", {
        method: "POST",
        body: JSON.stringify({ userId: member.id, name: name.trim(), storageRootId: root.id, folder: folder.trim(), encrypted: encryptionOpen && encrypted })
      });
      onMade({ id: answer.library.id, name: answer.library.name, member: member.displayName });
    } catch (err) {
      setError(err instanceof Error ? err.message : t("control:appSetup.documents.memberLibFailed"));
      setBusy(false);
    }
  };

  const loading = members === null || roots === null;
  return (
    <Modal variant="card" title={t("control:appSetup.documents.memberLibTitle")} busy={busy} onClose={onClose} onSubmit={(event) => void create(event)}>
      {loading ? (
        <p className="muted">{t("control:appSetup.documents.memberLibLoading")}</p>
      ) : roots.length === 0 ? (
        <MessageBox tone="warning" title={t("control:appSetup.documents.memberLibNoContainersTitle")}>{t("control:appSetup.documents.memberLibNoContainers")}</MessageBox>
      ) : (
        <div className="member-library-fields">
          <SelectField
            label={t("control:appSetup.documents.memberLibMember")}
            icon={<UserRound size={17} />}
            value={userId}
            onChange={chooseMember}
            disabled={busy}
            options={[{ value: "", label: t("control:appSetup.documents.memberLibChoose") }, ...members.map((entry) => ({ value: entry.id, label: entry.displayName }))]}
          />
          <Field label={t("control:appSetup.documents.memberLibName")} value={name} onChange={(value) => { setName(value); setNamed(true); }} disabled={busy} />
          <SelectField
            label={t("control:appSetup.documents.memberLibContainer")}
            icon={<HardDrive size={17} />}
            value={rootId}
            onChange={setRootId}
            disabled={busy}
            options={roots.map((entry) => ({ value: entry.id, label: entry.name }))}
          />
          <Field label={t("control:appSetup.documents.memberLibFolder")} value={folder} onChange={setFolder} required={false} disabled={busy} />
          {where && <p className="muted">{t("control:appSetup.documents.memberLibWhere", { path: where })}</p>}
          <ToggleSwitch
            checked={encryptionOpen && encrypted}
            onChange={setEncrypted}
            disabled={busy || !encryptionOpen}
            label={t("control:appSetup.documents.memberLibEncrypted")}
          />
          <p className="muted">{encryptionOpen ? t("control:appSetup.documents.memberLibEncryptedOn") : t("control:appSetup.documents.memberLibEncryptedOff")}</p>
          {member && (
            <MessageBox tone="info" title={t("control:appSetup.documents.memberLibPrivacyTitle")}>
              {t("control:appSetup.documents.memberLibPrivacy", { name: member.displayName })}
            </MessageBox>
          )}
        </div>
      )}
      {error && <MessageBox tone="error" title={t("control:appSetup.documents.memberLibFailed")}>{error}</MessageBox>}
      <div className="modal-actions">
        <Button variant="secondary" disabled={busy} onClick={onClose}>{t("common:common.cancel")}</Button>
        <Button variant="primary" type="submit" disabled={busy || loading || !member || !root || name.trim().length < 2}>
          <FolderPlus size={15} aria-hidden="true" />
          <span>{busy ? t("control:appSetup.documents.memberLibCreating") : t("control:appSetup.documents.memberLibCreate")}</span>
        </Button>
      </div>
    </Modal>
  );
}
