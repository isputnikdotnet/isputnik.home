import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Eye, Fingerprint, GitBranch, Images, KeyRound, LockOpen, MonitorSmartphone, Save, Shield, UserRound, UsersRound } from "lucide-react";
import { api, type PublicUser } from "../../../api";
import { controlHref, followRoute, memberHref, navigate, type MemberAccessSection, type MemberPageTab } from "../../../router";
import { Button } from "../../../shared/Button";
import type { ActionMenuItem } from "../../../shared/ActionMenu";
import { CommandRow, GroupedList, InfoRow, NavRow } from "../../../shared/GroupedList";
import { Field } from "../../../shared/Field";
import { MessageBox } from "../../../shared/MessageBox";
import { SelectField } from "../../../shared/SelectField";
import { avatarHue, avatarInitials, formatManagedDate } from "../../../shared/utils";
import { signInsHref } from "../sections/dashboard/SignInsView";
import { clearCachedUser } from "../../../offline/downloads";
import type { ManagedUser } from "../types";
import { WhoTheyAre, useAccessSubject } from "../access/AccessTabs";
import { useUserActions } from "./useUserActions";
import { MemberPhonesCard } from "./MemberPhonesCard";
import { Modal } from "../../../shared/Modal";
import { ControlBackBar } from "../ControlBackBar";
import { MemberAccessPage } from "./MemberAccessPage";
import { MemberActivity } from "./MemberActivity";
import { RouteTab } from "../../../shared/RouteTab";

// One member, one page: Members › Users › <name>, on four tabs that are real
// addresses (memberHref; owner, 2026-12-10):
//   • Overview — the profile, their personal library and phones (with its on/off),
//     a summary of their access, groups, who they are, and Delete;
//   • Access — what they can open, section by section (libraries, photos of people,
//     the family tree, stories, what was sent to them); the old tab addresses
//     (…/photos and so on) open it at that section;
//   • Sign-in & security — password, two-step, passkeys, lockout, device linking;
//   • Activity — what they did and what was done to the account.
//
// Two ways of saving: the profile (name, email, role) waits for Save changes
// in its own card, like every edit form; access — groups, who they are, libraries, people, the
// tree — saves as each choice is made, since each one is its own grant.

type UserRole = "admin" | "member";
const TABS: MemberPageTab[] = ["overview", "access", "security", "activity"];

export function MemberPage({ userId, tab, section, currentUser }: { userId: string; tab: MemberPageTab; section?: MemberAccessSection; currentUser: PublicUser }) {
  const { t } = useTranslation(["common", "controlAdmin", "control"]);
  const subject = useMemo(() => ({ subjectType: "user" as const, subjectId: userId }), [userId]);
  const state = useAccessSubject(subject);
  const { overview, people, error, setError, busy, setBusy, write, base, reload } = state;

  // The account row the Users list has: what the ⋮ menu and the status need.
  const [account, setAccount] = useState<ManagedUser | null>(null);
  const [missing, setMissing] = useState(false);
  const loadAccount = useCallback(async () => {
    const payload = await api<{ users: ManagedUser[] }>("/api/users");
    const found = payload.users.find((user) => user.id === userId) ?? null;
    setAccount(found);
    setMissing(!found);
  }, [userId]);
  useEffect(() => {
    loadAccount().catch((err) => setError(err instanceof Error ? err.message : t("controlAdmin:users.loadFailed")));
  }, [loadAccount, setError, t]);

  // The profile form, seeded once the account is known; Save goes quiet until the
  // next edit, since what was saved is the new baseline.
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<UserRole>("member");
  const [seededFor, setSeededFor] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [editing, setEditing] = useState<"profile" | "identity" | "phones" | null>(null);
  const [saveError, setSaveError] = useState("");
  useEffect(() => {
    if (!account || seededFor === account.id) return;
    setDisplayName(account.displayName);
    setEmail(account.email);
    setRole(account.role);
    setSeededFor(account.id);
  }, [account, seededFor]);

  const dirty = Boolean(account) && (displayName.trim() !== account!.displayName || email.trim() !== account!.email || role !== account!.role);
  const canSave = dirty && Boolean(displayName.trim() && email.trim());
  const roleLocked = account ? account.protectedFromDelete || account.id === currentUser.id : false;

  const saveProfile = async (event?: FormEvent) => {
    event?.preventDefault();
    if (!account || !canSave || saving) return;
    setSaving(true);
    setSaveError("");
    setSaved(false);
    try {
      await api(`/api/users/${account.id}`, {
        method: "PATCH",
        body: JSON.stringify({ displayName, email, role })
      });
      // The header and the access overview both carry the name: read them again.
      await Promise.all([loadAccount(), reload()]);
      setSaved(true);
      setEditing(null);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : t("controlAdmin:users.saveUserFailed"));
    } finally {
      setSaving(false);
    }
  };

  const actions = useUserActions({
    currentUserId: currentUser.id,
    onChanged: loadAccount,
    onDeleted: () => navigate(controlHref("users")),
    onError: setError
  });

  // "Preview as …" (server: core/preview.ts): the whole app as this member,
  // read-only, until Stop. A full load, so every screen starts as them.
  const startPreview = async () => {
    setBusy(true);
    setError("");
    try {
      await api("/api/preview", { method: "POST", body: JSON.stringify({ userId }) });
      clearCachedUser();
      window.location.href = "/";
    } catch (err) {
      setError(err instanceof Error ? err.message : t("controlAdmin:access.errors.preview"));
      setBusy(false);
    }
  };


  const name = account?.displayName ?? overview?.subject.name ?? "";

  const tabLabel = (id: MemberPageTab): string => t(`controlAdmin:member.tabs.${id}`);

  const usersHref = controlHref("users");

  return (
    <div className="member-page">
      <div className="member-page-head">
        <ControlBackBar section="users" list={{ href: usersHref, label: t("controlAdmin:member.backToUsers") }} />
        <div className="member-page-title-row">
          <div className="member-page-identity">
            <span className="member-page-avatar" aria-hidden="true" style={{ background: `hsl(${avatarHue(name)}, 58%, 52%)` }}>
              {name ? avatarInitials(name) : <UserRound size={28} />}
            </span>
            <div className="member-page-copy">
              <h1>{name || t("controlAdmin:access.loading")}</h1>
              {account && (
                <p className="member-page-subtitle">
                  <span>{account.email}</span>
                  <span aria-hidden="true">·</span>
                  <span>{account.role === "admin" ? t("controlAdmin:users.roleAdmin") : t("controlAdmin:users.roleMember")}</span>
                  <span className={`status-badge ${account.isActive ? "active" : "idle"}`}>
                    {account.isActive ? t("controlAdmin:member.statusActive") : t("controlAdmin:member.statusDeactivated")}
                  </span>
                  {account.id === currentUser.id && <span className="status-badge current">{t("controlAdmin:users.badgeCurrent")}</span>}
                  {account.protectedFromDelete && <span className="status-badge protected">{t("controlAdmin:users.badgeProtected")}</span>}
                  {account.locked && <span className="status-badge locked">{t("controlAdmin:users.badgeLocked")}</span>}
                </p>
              )}
            </div>
          </div>
          {account && (
            <div className="member-page-actions">
              {account.role === "member" && account.isActive && (
                <Button variant="secondary" disabled={busy} onClick={() => void startPreview()}>
                  <Eye size={15} aria-hidden="true" />
                  {t("controlAdmin:access.previewAs", { name })}
                </Button>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="control-tabs member-page-tabs" role="tablist" aria-label={t("controlAdmin:member.tabsAria", { name })}>
        {TABS.map((id) => {
          const href = memberHref(userId, id);
          const active = id === tab;
          return (
            <RouteTab key={id} selected={active} className={active ? "active" : undefined} href={href} onClick={followRoute}>
              {tabLabel(id)}
            </RouteTab>
          );
        })}
      </div>

      {error && <MessageBox tone="error" title={t("controlAdmin:access.errors.title")}>{error}</MessageBox>}
      {missing && <MessageBox tone="warning" title={t("controlAdmin:member.notFoundTitle")}>{t("controlAdmin:member.notFoundBody")}</MessageBox>}
      {!overview && !error && !missing && <p className="access-muted">{t("controlAdmin:access.loading")}</p>}

      {saved && <MessageBox tone="success" title={t("controlAdmin:access.saved")}>{t("controlAdmin:access.savedBody")}</MessageBox>}
      {tab === "overview" && account && overview && people && <div className="grouped-page">
        <p className="access-muted">{t("controlAdmin:member.design.overviewHint")}</p>
        <GroupedList title={t("controlAdmin:member.design.account")}>
          <CommandRow icon={<UserRound size={18}/>} label={t("controlAdmin:access.account.profile")} sub={account.email} value={t("controlAdmin:member.design.edit")} onClick={() => { setDisplayName(account.displayName); setEmail(account.email); setRole(account.role); setSaved(false); setSaveError(""); setEditing("profile"); }}/>
          <InfoRow icon={<Shield size={18}/>} label={t("controlAdmin:users.role")} sub={t("controlAdmin:member.design.roleHint")} value={account.role === "admin" ? t("controlAdmin:users.roleAdmin") : t("controlAdmin:users.roleMember")}/>
          <InfoRow icon={<UserRound size={18}/>} label={t("controlAdmin:member.status")} sub={t("controlAdmin:member.memberSince", {date: formatManagedDate(account.createdAt)})} value={t(account.isActive ? "controlAdmin:member.statusActive" : "controlAdmin:member.statusDeactivated")}/>
        </GroupedList>
        <GroupedList title={t("controlAdmin:member.design.identity")} note={t("controlAdmin:member.design.identityHint")}>
          <CommandRow icon={<GitBranch size={18}/>} label={t("controlAdmin:access.who.tree")} sub={overview.tree.me?.name ?? t("controlAdmin:access.family.meNone")} value={t("common:common.change")} onClick={() => setEditing("identity")}/>
          <CommandRow icon={<Images size={18}/>} label={t("controlAdmin:access.who.face")} sub={people.self?.name ?? t("controlAdmin:access.photos.selfNone")} value={t("common:common.change")} onClick={() => setEditing("identity")}/>
          <NavRow summary icon={<MonitorSmartphone size={18}/>} label={t("controlAdmin:member.design.phones")} sub={t("controlAdmin:member.design.phonesHint")} value={t("controlAdmin:member.design.view")} onClick={() => setEditing("phones")}/>
        </GroupedList>
        <GroupedList title={t("controlAdmin:member.tabs.access")}><NavRow summary icon={<UsersRound size={18}/>} label={t("controlAdmin:member.design.accessSummary")} sub={overview.groups.map(g => g.name).join(", ") || t("controlAdmin:access.groups.none")} value={t("controlAdmin:member.design.reviewAccess")} href={memberHref(userId,"access")}/></GroupedList>
        <GroupedList title={t("controlAdmin:member.design.deactivation")} note={!actions.canDelete(account) ? t("controlAdmin:users.cannotDelete") : undefined}><CommandRow icon={<UserRound size={18}/>} iconTone="danger" label={t("controlAdmin:member.design.deactivate")} sub={t("controlAdmin:member.design.deactivateHint")} value={t("controlAdmin:member.design.deactivate")} disabled={busy || !actions.canDelete(account)} onClick={() => actions.askDelete(account)}/></GroupedList>
      </div>}
      {editing === "profile" && account && <Modal title={t("controlAdmin:member.design.editProfile", {name})} className="user-form-modal" busy={saving} onClose={() => setEditing(null)} onSubmit={saveProfile}>              <div className="access-profile-grid">
                <Field label={t("controlAdmin:users.displayName")} value={displayName} onChange={(value) => { setDisplayName(value); setSaved(false); }} autoComplete="name" />
                <Field label={t("common.email")} type="email" value={email} onChange={(value) => { setEmail(value); setSaved(false); }} autoComplete="email" />
                <SelectField
                  label={t("controlAdmin:users.role")}
                  icon={<Shield size={17} />}
                  value={role}
                  disabled={roleLocked}
                  onChange={(value) => { setRole(value as UserRole); setSaved(false); }}
                  options={[
                    { value: "member", label: t("controlAdmin:users.roleMember") },
                    { value: "admin", label: t("controlAdmin:users.roleAdmin") }
                  ]}
                />
                <div className="field member-status-field">
                  <span>{t("controlAdmin:member.status")}</span>
                  <div className="member-status-value">
                    <span className={`status-badge ${account.isActive ? "active" : "idle"}`}>
                      {account.isActive ? t("controlAdmin:member.statusActive") : t("controlAdmin:member.statusDeactivated")}
                    </span>
                    <small>{t("controlAdmin:member.memberSince", { date: formatManagedDate(account.createdAt) })}</small>
                  </div>
                </div>
                {roleLocked && (
                  <MessageBox tone="info" title={t("controlAdmin:users.roleLockedTitle")}>{t("controlAdmin:users.roleLockedBody")}</MessageBox>
                )}
                {saveError && <MessageBox tone="error" title={t("controlAdmin:users.saveUserFailed")}>{saveError}</MessageBox>}
                {saved && !saveError && <MessageBox tone="success" title={t("controlAdmin:access.saved")}>{t("controlAdmin:access.savedBody")}</MessageBox>}
                {/* Save sits with the fields it saves; Enter in a field does the same. */}
                <div className="modal-actions member-profile-actions"><Button variant="secondary" onClick={() => setEditing(null)} disabled={saving}>{t("common:common.cancel")}</Button>
                  <Button variant="primary" type="submit" disabled={!canSave || saving || busy}>
                    <Save size={16} aria-hidden="true" />
                    <span>{saving ? t("control:ui.saving") : t("control:ui.saveChanges")}</span>
                  </Button>
                </div>
              </div>
</Modal>}
      {editing === "identity" && overview && people && <Modal title={t("controlAdmin:member.design.changeIdentity")} busy={busy} onClose={() => setEditing(null)}>
        <p className="access-muted">{t("controlAdmin:member.design.identityHint")}</p>
        {error && <MessageBox tone="error" title={t("controlAdmin:access.errors.title")}>{error}</MessageBox>}
        <WhoTheyAre me={overview.tree.me ?? null} face={people.self ?? null} busy={busy}
          onTreePerson={(personId, galleryPersonId) => void write(async () => {
            await api(`/api/family-tree/users/${encodeURIComponent(userId)}/person`, {method:"PUT",body:JSON.stringify({personId})});
            if (personId && galleryPersonId && !people.self) await api(`/api/library/gallery/access/${base}/self`,{method:"PUT",body:JSON.stringify({personId:galleryPersonId,showPhotos:false})});
          })}
          onFace={personId => void write(() => api(`/api/library/gallery/access/${base}/self`,{method:"PUT",body:JSON.stringify({personId,showPhotos:personId ? people.self?.showPhotos ?? false : false})}))}/>
        <div className="modal-actions"><Button variant="secondary" disabled={busy} onClick={() => setEditing(null)}>{t("common:common.close")}</Button></div>
      </Modal>}
      {editing === "phones" && <Modal title={t("controlAdmin:member.design.phones")} className="ax-modal" onClose={() => setEditing(null)}><MemberPhonesCard userId={userId} name={name}/><div className="modal-actions"><Button variant="secondary" onClick={() => setEditing(null)}>{t("common:common.close")}</Button></div></Modal>}

      {overview && tab === "access" && <MemberAccessPage state={state} name={name} userId={userId} section={section}/> }

      {tab === "security" && account && (
        <div className="member-page-grid">
          <SignInCard account={account} name={name} items={actions.menuItems(account, { withDelete: false })} />
        </div>
      )}

      {tab === "activity" && (
        <div className="member-page-grid">
          <MemberActivity userId={userId} name={name} />
        </div>
      )}

      {actions.dialogs}

    </div>
  );
}

// Sign-in & security: how they sign in, each row with the one thing an admin can do
// about it. The verbs are the same actions (and dialogs) the Users list offers.
function SignInCard({ account, name, items }: { account: ManagedUser; name: string; items: ActionMenuItem[] }) {
  const { t } = useTranslation(["controlAdmin"]);
  const item = (key: string) => items.find((entry) => entry.key === key);
  const row = (key: string) => {
    const entry = item(key);
    return { onClick: () => entry?.onSelect(), disabled: !entry || Boolean(entry.disabledReason) };
  };
  const mfa = !account.mfaEnabled
    ? t("controlAdmin:member.security.mfaOff")
    : account.mfaMethod === "email" ? t("controlAdmin:member.security.mfaEmail") : t("controlAdmin:member.security.mfaApp");
  const windowOpen = account.deviceLinkWindowExpiresAt;
  const sessionsHref = signInsHref({ user: account.id });
  return (
    <div className="grouped-page">
      <p className="access-muted">{t("controlAdmin:member.design.securityHint", { name })}</p>
      <GroupedList title={t("controlAdmin:member.design.methods")}>
        <CommandRow icon={<KeyRound size={16} />} label={t("controlAdmin:member.security.password")} sub={t("controlAdmin:member.security.passwordSub")} value={t("controlAdmin:member.security.passwordVerb")} {...row("password")} />
        <CommandRow icon={<Shield size={16} />} label={t("controlAdmin:member.security.mfa")} sub={mfa} value={t("controlAdmin:member.security.mfaVerb")} {...row("mfa")} />
        <CommandRow
          icon={<Fingerprint size={16} />}
          label={t("controlAdmin:member.security.passkeys")}
          sub={account.passkeyCount > 0 ? t("controlAdmin:member.security.passkeysCount", { count: account.passkeyCount }) : t("controlAdmin:member.security.passkeysNone")}
          value={t("controlAdmin:member.security.passkeysVerb")}
          {...row("passkeys")}
        />
      </GroupedList>
      <GroupedList title={t("controlAdmin:member.design.recovery")} note={t("controlAdmin:member.design.securityNote")}>
        <CommandRow
          icon={<LockOpen size={16} />}
          label={t("controlAdmin:member.security.lockout")}
          sub={account.locked ? t("controlAdmin:member.security.locked") : t("controlAdmin:member.security.notLocked")}
          value={t("controlAdmin:member.security.lockoutVerb")}
          {...row("unlock")}
        />
        <CommandRow
          icon={<MonitorSmartphone size={16} />}
          label={t("controlAdmin:member.security.linking")}
          sub={windowOpen ? t("controlAdmin:member.security.linkingOpen", { time: formatManagedDate(windowOpen) }) : t("controlAdmin:member.security.linkingClosed")}
          value={windowOpen ? t("controlAdmin:member.security.linkingCancel") : t("controlAdmin:member.security.linkingAllow")}
          {...row("device-window")}
        />
      </GroupedList>
      <GroupedList title={t("controlAdmin:member.security.sessionsTitle")}>
        <NavRow
          icon={<MonitorSmartphone size={16} />}
          label={t("controlAdmin:member.security.sessionsAll")}
          value={account.activeSessions > 0 ? t("controlAdmin:member.security.sessions", { count: account.activeSessions }) : t("controlAdmin:member.security.sessionsNone")}
          href={sessionsHref}
        />
      </GroupedList>
    </div>
  );
}
