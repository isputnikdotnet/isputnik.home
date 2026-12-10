import { useEffect, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Copy, Link2, Shield, UserPlus } from "lucide-react";
import { api } from "../../../api";
import { Button } from "../../../shared/Button";
import { CheckChoice } from "../../../shared/ChoiceGroup";
import { Field } from "../../../shared/Field";
import { MessageBox } from "../../../shared/MessageBox";
import { Modal } from "../../../shared/Modal";
import { SegmentedControl } from "../../../shared/SegmentedControl";
import { SelectField } from "../../../shared/SelectField";

type Way = "invite" | "create";
type UserRole = "admin" | "member";
interface Group { id: string; name: string }

// Users › Add person (owner, 2026-12-10): ONE way in for a new person, where there
// used to be "New user" here and "New invite" on Invite links. An invite link is the
// default — they choose their own password and arrive in the groups ticked; creating
// the account yourself (a name, an address and a first password) is the other choice.
// Invite links keeps the list of open links, to see and revoke them.
export function AddPersonDialog({ onClose, onCreated }: {
  onClose: () => void;
  /** Something was made: reload the list. `restoredName` when the address belonged to a
   *  deleted account, which came back instead of a second one being made. */
  onCreated: (result: { restoredName?: string }) => void;
}) {
  const { t } = useTranslation(["common", "controlAdmin", "control"]);
  const [way, setWay] = useState<Way>("invite");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // An invite link: the groups its person joins (not Everyone or the admins).
  const [groups, setGroups] = useState<Group[] | null>(null);
  const [joinGroups, setJoinGroups] = useState<Set<string>>(new Set());
  const [inviteUrl, setInviteUrl] = useState("");
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    api<{ groups: Group[] }>("/api/groups")
      .then((payload) => setGroups(payload.groups.filter((group) => group.id !== "grp-everyone" && group.id !== "grp-system-admins")))
      .catch(() => setGroups([]));
  }, []);

  // The account made here.
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<UserRole>("member");

  const canCreate = Boolean(displayName.trim() && email.trim() && password.length >= 8);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      if (way === "invite") {
        const payload = await api<{ invite: { url: string } }>("/api/invites", {
          method: "POST",
          body: JSON.stringify({ role: "member", expiresInDays: 7, groupIds: [...joinGroups] })
        });
        setInviteUrl(payload.invite.url);
        onCreated({});
      } else {
        if (!canCreate) return;
        const result = await api<{ restored?: boolean }>("/api/users", {
          method: "POST",
          body: JSON.stringify({ displayName, email, password, role })
        });
        onCreated({ restoredName: result.restored ? displayName : undefined });
        onClose();
      }
    } catch (err) {
      setError(err instanceof Error
        ? err.message
        : way === "invite" ? t("control:invites.unableToCreate") : t("controlAdmin:users.createFailed"));
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    await navigator.clipboard.writeText(inviteUrl);
    setCopied(true);
  };

  if (inviteUrl) {
    return (
      <Modal title={t("controlAdmin:users.addPerson.linkReady")} className="add-person-modal" onClose={onClose}>
        <p>{t("controlAdmin:users.addPerson.linkReadyBody")}</p>
        <section className="created-invite" aria-label={t("control:invites.newInviteLinkAria")}>
          <div className="invite-box">
            <input value={inviteUrl} readOnly aria-label={t("control:invites.newInviteLinkLabel")} />
            <Button variant="icon" onClick={() => void copy()} title={t("control:invites.copyTitle")} aria-label={t("control:invites.copyAria")}>
              <Copy size={18} />
            </Button>
          </div>
          {copied && <small className="access-muted">{t("controlAdmin:users.addPerson.copied")}</small>}
        </section>
        <div className="modal-actions">
          <Button variant="primary" onClick={onClose} autoFocus>{t("control:ui.done")}</Button>
        </div>
      </Modal>
    );
  }

  return (
    <Modal title={t("controlAdmin:users.addPerson.title")} className="add-person-modal user-form-modal" busy={busy} onClose={onClose} onSubmit={submit}>
      <SegmentedControl<Way>
        label={t("controlAdmin:users.addPerson.how")}
        value={way}
        onChange={(next) => { setWay(next); setError(""); }}
        disabled={busy}
        options={[
          { value: "invite", label: t("controlAdmin:users.addPerson.invite"), icon: <Link2 size={15} aria-hidden="true" /> },
          { value: "create", label: t("controlAdmin:users.addPerson.create"), icon: <UserPlus size={15} aria-hidden="true" /> }
        ]}
      />

      {way === "invite" ? (
        <>
          <p>{t("controlAdmin:users.addPerson.inviteIntro")}</p>
          {groups && groups.length > 0 && (
            <fieldset className="add-person-groups">
              <legend>{t("control:invites.joinsGroups")}</legend>
              <small className="access-muted">{t("control:invites.joinsHint")}</small>
              {groups.map((group) => (
                <CheckChoice
                  key={group.id}
                  label={group.name}
                  checked={joinGroups.has(group.id)}
                  onChange={(checked) => setJoinGroups((current) => {
                    const next = new Set(current);
                    if (checked) next.add(group.id); else next.delete(group.id);
                    return next;
                  })}
                />
              ))}
            </fieldset>
          )}
        </>
      ) : (
        <>
          <p>{t("controlAdmin:users.addPerson.createIntro")}</p>
          <Field label={t("controlAdmin:users.displayName")} value={displayName} onChange={setDisplayName} autoComplete="name" />
          <Field label={t("common.email")} type="email" value={email} onChange={setEmail} autoComplete="email" />
          <Field label={t("common.password")} type="password" minLength={8} value={password} onChange={setPassword} autoComplete="new-password" />
          <SelectField
            label={t("controlAdmin:users.role")}
            icon={<Shield size={17} />}
            value={role}
            onChange={(value) => setRole(value as UserRole)}
            options={[
              { value: "member", label: t("controlAdmin:users.roleMember") },
              { value: "admin", label: t("controlAdmin:users.roleAdmin") }
            ]}
          />
        </>
      )}

      {error && (
        <MessageBox tone="error" title={way === "invite" ? t("control:invites.unableToCreateTitle") : t("controlAdmin:users.createFailed")}>{error}</MessageBox>
      )}
      <div className="modal-actions">
        <Button variant="secondary" onClick={onClose} disabled={busy}>{t("common.cancel")}</Button>
        {way === "invite" ? (
          <Button variant="primary" type="submit" disabled={busy}>
            {busy ? t("control:invites.creating") : t("control:invites.createLink")}
          </Button>
        ) : (
          <Button variant="primary" type="submit" disabled={busy || !canCreate}>
            {busy ? t("controlAdmin:users.creating") : t("controlAdmin:users.createUser")}
          </Button>
        )}
      </div>
    </Modal>
  );
}
