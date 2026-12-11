import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../../../api";
import { AccessControl, ACCESS_ROLE_DOT, type AccessGrant } from "../../../shared/AccessControl";
import { AccessDialog } from "../../../shared/AccessDialog";
import { MessageBox } from "../../../shared/MessageBox";
import { LibraryMembersDialog } from "../sections/LibraryMembersEditor";
import { StoryCollectionAccessModal } from "../../stories/StoryCollectionAccessModal";
import { PersonSharingModal } from "../../gallery/PersonSharingModal";
import type { AccessOverview } from "../access/types";
import type { ManagedGroup, ManagedUser } from "../types";

export type MemberResource =
  | { kind: "library"; item: AccessOverview["libraries"][number] }
  | { kind: "story" | "person" | "branch" | "branchPhotos"; item: { id: string; name: string } };

/** Object-specific adapters; every editor uses the app's shared access window. */
export function MemberResourceDialog({ resource, onClose }: { resource: MemberResource; onClose: () => void }) {
  if (resource.kind === "story") return <StoryCollectionAccessModal collectionId={resource.item.id} collectionTitle={resource.item.name} onClose={onClose}/>;
  if (resource.kind === "person") return <PersonSharingModal person={resource.item} onClose={onClose}/>;
  return <ResourceEditor key={`${resource.kind}:${resource.item.id}`} resource={resource} onClose={onClose}/>;
}

function ResourceEditor({ resource, onClose }: { resource: MemberResource; onClose: () => void }) {
  const { t } = useTranslation(["common", "controlAdmin", "family"]);
  const [users, setUsers] = useState<ManagedUser[]>([]);
  const [groups, setGroups] = useState<ManagedGroup[]>([]);
  const [members, setMembers] = useState<AccessGrant[] | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const photos = resource.kind === "branchPhotos";
  const endpoint = photos ? `/api/library/gallery/branches/${encodeURIComponent(resource.item.id)}/sharing` : `/api/family-tree/tags/${encodeURIComponent(resource.item.id)}/editors`;
  const loadMembers = useCallback(async () => {
    const payload = await api<{ subjects?: AccessGrant[]; editors?: AccessGrant[] }>(endpoint);
    setMembers((payload.subjects ?? payload.editors ?? []).map(member => ({ ...member, name: member.name ?? t("family:tagAccess.deletedLabel"), role: photos ? "" : member.role })));
  }, [endpoint, photos, t]);
  useEffect(() => {
    let live = true;
    Promise.all([api<{users:ManagedUser[]}>("/api/users"), api<{groups:ManagedGroup[]}>("/api/groups")])
      .then(async ([u,g]) => {
        if (!live) return;
        setUsers(u.users); setGroups(g.groups);
        if (resource.kind !== "library") await loadMembers();
        if (live) setLoaded(true);
      }).catch(err => { if (live) setError(err instanceof Error ? err.message : t("controlAdmin:access.errors.load")); });
    return () => { live = false; };
  }, [loadMembers, resource.kind, t]);
  const change = async (subjectType: string, subjectId: string, role: string | null) => {
    setBusy(true); setError("");
    try {
      const subjectPath = `${endpoint}/${subjectType}/${encodeURIComponent(subjectId)}`;
      await api(role === null || photos ? subjectPath : endpoint, role === null ? {method:"DELETE"} : photos ? {method:"PUT"} : {method:"POST",body:JSON.stringify({subjectType,subjectId,role})});
      await loadMembers();
    } catch(err) { setError(err instanceof Error ? err.message : t("controlAdmin:access.errors.save")); }
    finally { setBusy(false); }
  };
  if (loaded && resource.kind === "library") return <LibraryMembersDialog library={resource.item} users={users} groups={groups} onClose={onClose}/>;
  return <AccessDialog title={t("common:access.titleFor", {name:resource.item.name})} busy={busy} error={error} onClose={onClose}>
    {!loaded && !error && <p className="access-muted">{t("controlAdmin:access.loading")}</p>}
    {loaded && members && <><MessageBox tone="info" title={t("controlAdmin:member.design.manageAccess")}>{t("controlAdmin:member.design.inheritedNote")}</MessageBox><AccessControl
      roles={photos ? [] : [{value:"contributor",label:t("family:tagAccess.roleEditor"),tagline:t("family:tagAccess.roleEditorTagline"),dot:ACCESS_ROLE_DOT.contributor},{value:"deny",label:t("family:tagAccess.roleBlocked"),tagline:t("family:tagAccess.roleBlockedTagline"),dot:ACCESS_ROLE_DOT.deny}]}
      defaultRole="contributor" members={members} busy={busy}
      candidates={{users:users.map(user=>({id:user.id,name:user.displayName,sub:user.email})),groups:groups.map(group=>({id:group.id,name:group.name}))}}
      onGrant={(type,id,role)=>change(type,id,role)} onRevoke={(type,id)=>change(type,id,null)}/></>}
  </AccessDialog>;
}
