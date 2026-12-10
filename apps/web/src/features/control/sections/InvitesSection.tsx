import { useState, useEffect, useCallback, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { Link2, Trash2, UserPlus } from "lucide-react";
import { api } from "../../../api";
import { MessageBox } from "../../../shared/MessageBox";
import { ConfirmDialog } from "../../../shared/ConfirmDialog";
import { RefreshButton } from "../../../shared/RefreshButton";
import { ActionRow, GroupedList, GroupedSearch, InfoRow, NavRow } from "../../../shared/GroupedList";
import { controlHref } from "../../../router";
import { queryPageHref, useQueryPage } from "../../../shared/useQueryPage";
import { formatManagedDate } from "../../../shared/utils";
import type { ManagedInvite } from "../types";
import { ControlSectionHead } from "../ControlSectionHead";
import { EmailSetupPrompt } from "./EmailSetupPrompt";
import { GuestLinks, useAppsStatus } from "./AppsSection";
import i18n from "../../../i18n";

// Plain lookup functions rather than module-level consts, so a language switch
// is picked up (see docs/i18n-plan.md's namespace-key typing pitfall about
// module-level lookups needing to be functions, not frozen consts).
function inviteRoleLabel(role: ManagedInvite["role"]): string {
  return role === "admin" ? i18n.t("control:invites.roleAdmin") : i18n.t("control:invites.roleMember");
}

function inviteStatusLabel(status: ManagedInvite["status"]): string {
  switch (status) {
    case "active": return i18n.t("control:invites.statusActive");
    case "expired": return i18n.t("control:invites.statusExpired");
    case "used": return i18n.t("control:invites.statusUsed");
  }
}

const statusTone = (status: ManagedInvite["status"]) => (status === "active" ? "ok" as const : "muted" as const);

// Members › Invite links as rows (control panel v2): a search field over the
// invites, each row saying who made it, what it joins and its state, and opening a
// page of its own, where it can be revoked. New links are made with Users › Add person
// (owner, 2026-12-10), so there is one way to add someone; this tab is for the links.
export function InvitesSection() {
  const { t } = useTranslation(["common", "control"]);
  // Guests asked into one game match are invites too, of a narrower kind; their
  // card shows while Games is set up (it was under Apps › Installed until 4.45).
  const gamesConfigured = useAppsStatus().apps?.some((app) => app.id === "games" && app.configured) ?? false;
  const [invites, setInvites] = useState<ManagedInvite[]>([]);
  const [error, setError] = useState("");
  const [modalError, setModalError] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [pendingDelete, setPendingDelete] = useState<ManagedInvite | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadInvites = useCallback(async () => {
    const payload = await api<{ invites: ManagedInvite[] }>("/api/invites");
    setInvites(payload.invites);
  }, []);

  useEffect(() => {
    loadInvites().catch((err) => setError(err instanceof Error ? err.message : t("control:invites.unableToLoad")));
  }, [loadInvites, t]);

  // An invite opens a page of its own (?show=invite:<id>) with its details and Delete.
  const [show, go] = useQueryPage();
  const openInvite = show?.startsWith("invite:") ? invites.find((invite) => invite.id === show.slice(7)) ?? null : null;

  const visibleInvites = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return invites;
    return invites.filter((invite) => [
      inviteRoleLabel(invite.role),
      inviteStatusLabel(invite.status),
      invite.createdByName,
      invite.usedByName ?? ""
    ].some((value) => value.toLowerCase().includes(query)));
  }, [invites, searchQuery]);

  const deleteInvite = async () => {
    if (!pendingDelete) return;

    setDeleting(true);
    setModalError("");
    try {
      await api(`/api/invites/${pendingDelete.id}`, { method: "DELETE" });
      setPendingDelete(null);
      go(null);
      await loadInvites();
    } catch (err) {
      setModalError(err instanceof Error ? err.message : t("control:invites.unableToDelete"));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <>
      <ControlSectionHead
        title={openInvite ? t("control:invites.inviteRow", { role: inviteRoleLabel(openInvite.role) }) : undefined}
        back={show ? { href: queryPageHref(null), label: t("control:ui.back") } : undefined}
        section="invites"
        icon={<UserPlus size={30} />}
        iconClassName="invites"
        description={t("control:invites.description")}
      >
        <div className="row-actions">
          <RefreshButton
            onRefresh={async () => {
              setError("");
              try {
                await loadInvites();
              } catch (err) {
                setError(err instanceof Error ? err.message : t("control:invites.unableToRefresh"));
                throw err;
              }
            }}
          />
        </div>
      </ControlSectionHead>

      <div className="grouped-page">
        {error && <MessageBox tone="error" title={t("control:invites.errorTitle")}>{error}</MessageBox>}
        {!openInvite && <EmailSetupPrompt />}
        {openInvite ? (
          <>
            <GroupedList>
              <InfoRow label={t("control:invites.thStatus")} value={inviteStatusLabel(openInvite.status)} valueTone={statusTone(openInvite.status)} />
              <InfoRow label={t("control:invites.thExpires")} value={formatManagedDate(openInvite.expiresAt)} />
              <InfoRow
                label={t("control:invites.thUsed")}
                value={openInvite.usedAt
                  ? (openInvite.usedByName
                    ? t("control:invites.usedOnByName", { date: formatManagedDate(openInvite.usedAt), name: openInvite.usedByName })
                    : formatManagedDate(openInvite.usedAt))
                  : t("control:invites.notUsed")}
              />
              <InfoRow label={t("control:invites.createdBy", { name: openInvite.createdByName, date: formatManagedDate(openInvite.createdAt) })} />
              {openInvite.groups.length > 0 && (
                <InfoRow label={t("control:invites.joinsRow", { names: openInvite.groups.map((group) => group.name).join(", ") })} />
              )}
            </GroupedList>
            <GroupedList note={t("control:invites.deleteBody2")}>
              <ActionRow
                tone="danger"
                label={t("control:invites.deleteConfirmLabel")}
                onClick={() => {
                  setModalError("");
                  setPendingDelete(openInvite);
                }}
              />
            </GroupedList>
          </>
        ) : (
          <>
            <GroupedSearch value={searchQuery} onChange={setSearchQuery} label={t("control:invites.searchAria")} placeholder={t("control:invites.searchPlaceholder")} />
            <GroupedList note={visibleInvites.length === 0 ? (invites.length === 0 ? t("control:invites.emptyNone") : t("control:invites.emptyFiltered")) : undefined}>
              {!searchQuery.trim() && (
                <NavRow icon={<UserPlus size={17} />} label={t("control:invites.addPerson")} sub={t("control:invites.addPersonSub")} href={controlHref("users")} />
              )}
              {visibleInvites.map((invite) => (
                <NavRow
                  key={invite.id}
                  icon={<Link2 size={17} />}
                  iconTone={invite.status === "active" ? "ok" : "muted"}
                  label={t("control:invites.inviteRow", { role: inviteRoleLabel(invite.role) })}
                  sub={[
                    t("control:invites.createdBy", { name: invite.createdByName, date: formatManagedDate(invite.createdAt) }),
                    invite.groups.length > 0 ? t("control:invites.joinsRow", { names: invite.groups.map((group) => group.name).join(", ") }) : null
                  ].filter(Boolean).join(" · ")}
                  value={inviteStatusLabel(invite.status)}
                  valueTone={statusTone(invite.status)}
                  onClick={() => go(`invite:${invite.id}`)}
                />
              ))}
            </GroupedList>
            {gamesConfigured && <GuestLinks />}
          </>
        )}
      </div>

      {pendingDelete && (
        <ConfirmDialog
          title={t("control:invites.deleteConfirmTitle", { role: inviteRoleLabel(pendingDelete.role) })}
          confirmLabel={t("control:invites.deleteConfirmLabel")}
          busyLabel={t("control:ui.deleting")}
          confirmIcon={<Trash2 size={15} />}
          danger
          rich
          busy={deleting}
          error={modalError}
          onConfirm={deleteInvite}
          onCancel={() => setPendingDelete(null)}
        >
          <p>{t("control:invites.deleteBody1")}</p>
          <p><strong>{t("control:invites.deleteBody2")}</strong></p>
        </ConfirmDialog>
      )}

    </>
  );
}
