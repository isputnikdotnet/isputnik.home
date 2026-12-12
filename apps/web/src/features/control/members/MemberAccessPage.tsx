import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { BookOpenText, GitBranch, Images, Inbox, LibraryBig, Share2, UsersRound } from "lucide-react";
import { api } from "../../../api";
import { memberHref, navigate, type MemberAccessSection } from "../../../router";
import { Button } from "../../../shared/Button";
import { Modal } from "../../../shared/Modal";
import { MessageBox } from "../../../shared/MessageBox";
import { AccessControl } from "../../../shared/AccessControl";
import { CheckChoice } from "../../../shared/ChoiceGroup";
import { CheckRow, CommandRow, GroupedList, InfoRow, NavRow, ToggleRow } from "../../../shared/GroupedList";
import { inboxLevel, useGrantWords, type AccessSubjectState } from "../access/AccessTabs";
import { MemberResourceDialog, type MemberResource } from "./MemberResourceDialog";

type Area = MemberAccessSection | "groups" | "inbox" | "people" | "branches";

export function MemberAccessPage({state, name, userId, section}: {state:AccessSubjectState; name:string; userId:string; section?:MemberAccessSection}) {
  const { t } = useTranslation(["common", "controlAdmin", "family", "stories"]);
  const { overview, people, busy, error, setError, write, reload, base, body, del } = state;
  const { access, libraryRole } = useGrantWords();
  const [area, setArea] = useState<Area|null>(section ?? null);
  const [resource, setResource] = useState<MemberResource|null>(null);
  const [allPeople, setAllPeople] = useState<{id:string;name:string;photos:number}[]|null>(null);
  const [allGroups, setAllGroups] = useState<{id:string;name:string}[]|null>(null);
  useEffect(() => { setArea(section ?? null); }, [section, userId]);
  useEffect(() => {
    if (area !== "people" && area !== "groups") return;
    let live = true;
    const load = area === "people"
      // The family's names: an admin's own name for someone is theirs alone, and only
      // a person the family has named can be shared.
      ? api<{people:{id:string;name:string;familyName?:string;faceCount:number}[]}>("/api/library/gallery/people").then(p => { if (live) setAllPeople(p.people.map(person=>({id:person.id,name:(person.familyName ?? person.name).trim(),photos:person.faceCount})).filter(person=>person.name)); })
      : api<{groups:{id:string;name:string}[]}>("/api/groups").then(p => { if (live) setAllGroups(p.groups.filter(group=>!['grp-everyone','grp-system-admins'].includes(group.id))); });
    load.catch(err => {if(live)setError(err instanceof Error?err.message:t("controlAdmin:access.errors.load"));});
    return () => { live = false; };
  }, [area, setError, t]);
  if (!overview) return null;
  const close = () => { setArea(null); if(section) navigate(memberHref(userId,"access")); };
  const afterResource = () => { setResource(null); void reload().catch(err=>setError(err instanceof Error?err.message:t("controlAdmin:access.errors.load"))); };
  const titles:Record<Area,string>={libraries:t("controlAdmin:access.tabs.libraries"),photos:t("controlAdmin:access.tabs.photos"),family:t("controlAdmin:access.family.tree"),stories:t("controlAdmin:access.family.collections"),shared:t("controlAdmin:access.tabs.sharedWith"),groups:t("controlAdmin:access.groups.title"),inbox:t("controlAdmin:access.family.inbox"),people:t("controlAdmin:access.photos.othersTitle"),branches:t("controlAdmin:access.photos.branchesTitle")};
  const blocked = overview.libraries.filter(item=>access(item,libraryRole).blocked).length;
  const summary = [t("controlAdmin:member.design.libraryCount", {count:overview.libraries.filter(item=>item.effective!==null).length}),blocked?t("controlAdmin:member.design.blockedCount",{count:blocked}):""].filter(Boolean).join(" · ");
  const inbox = overview.inbox;
  const inboxEffective = inbox?.effective === "manager" ? t("controlAdmin:appStorage.reviewers.levels.keep") : inbox?.effective === "contributor" ? t("controlAdmin:appStorage.reviewers.levels.details") : t("controlAdmin:access.family.notReviewer");
  const roleForStory = (role:Parameters<typeof libraryRole>[0]) => t(`stories:collections.roles.${role==='member'?'viewer':role}`);
  const personDetail = (counts:{shared:number;toReview:number}) => [t("controlAdmin:access.photos.count",{count:counts.shared}),counts.toReview?t("controlAdmin:access.photos.toReview",{count:counts.toReview}):""].filter(Boolean).join(" · ");
  const photoSource = (direct:boolean, groups:{name:string}[]) => [direct?t("controlAdmin:member.libraries.givenDirectly"):"",...groups.map(group=>t("controlAdmin:access.fromGroup",{group:group.name}))].filter(Boolean).join(" · ");
  return <div className="grouped-page">
    <p className="access-muted">{t("controlAdmin:member.design.accessHint",{name})}</p>
    <GroupedList title={t("controlAdmin:member.design.sources")} note={t("controlAdmin:member.design.blockedWins")}>
      <InfoRow icon={<UsersRound size={18}/>} label={t("controlAdmin:access.family.everyone")} sub={t("controlAdmin:member.design.everyoneHint")} value={t("controlAdmin:member.design.defaults")}/>
      <CommandRow icon={<UsersRound size={18}/>} label={t("controlAdmin:access.groups.title")} sub={overview.groups.map(group=>group.name).join(", ")||t("controlAdmin:access.groups.none")} value={t("common:common.change")} onClick={()=>setArea("groups")}/>
    </GroupedList>
    <GroupedList title={t("controlAdmin:member.design.accessAreas",{name})}>
      <NavRow summary icon={<LibraryBig size={18}/>} label={titles.libraries} sub={t("controlAdmin:member.design.librariesHint")} value={summary} valueTone={blocked?'warn':undefined} onClick={()=>setArea("libraries")}/>
      <NavRow summary icon={<Images size={18}/>} label={titles.photos} sub={t("controlAdmin:member.design.photosHint")} value={people?[t("controlAdmin:member.design.photosCount",{count:people.people.length}),t("controlAdmin:member.design.branchesCount",{count:people.branches.length})].join(" · "):t("controlAdmin:access.loading")} onClick={()=>setArea("photos")}/>
      <NavRow summary icon={<GitBranch size={18}/>} label={titles.family} sub={t("controlAdmin:member.design.treeHint")} value={t(overview.tree.canSee?"controlAdmin:access.family.canSee":"controlAdmin:access.blocked")} onClick={()=>setArea("family")}/>
      <NavRow summary icon={<BookOpenText size={18}/>} label={titles.stories} sub={t("controlAdmin:member.design.storiesHint")} value={t("controlAdmin:member.design.sharedCount",{count:overview.collections.filter(item=>item.effective!==null).length})} onClick={()=>setArea("stories")}/>
      {inbox&&<NavRow summary icon={<Inbox size={18}/>} label={titles.inbox} sub={t("controlAdmin:member.design.inboxHint")} value={inboxEffective} onClick={()=>setArea("inbox")}/>}
      <NavRow summary icon={<Share2 size={18}/>} label={titles.shared} sub={t("controlAdmin:member.design.sharedHint")} value={t("controlAdmin:member.design.sharedCount",{count:overview.shares.length})} onClick={()=>setArea("shared")}/>
    </GroupedList>
    {area&&<Modal title={titles[area]} className="ax-modal" busy={busy} onClose={close}>
      {error&&<MessageBox tone="error" title={t("controlAdmin:access.errors.title")}>{error}</MessageBox>}
      <div className="grouped-page">
      {area==='groups'&&<>
        <p className="access-muted">{t("controlAdmin:member.design.groupHint")}</p>
        {!allGroups&&!error&&<p className="access-muted">{t("controlAdmin:access.loading")}</p>}
        {allGroups?.map(group=><CheckChoice key={group.id} label={group.name} checked={overview.groups.some(item=>item.id===group.id)} disabled={busy} onChange={on=>void write(()=>api(on?`/api/groups/${encodeURIComponent(group.id)}/members`:`/api/groups/${encodeURIComponent(group.id)}/members/${encodeURIComponent(userId)}`,on?{method:"POST",body:JSON.stringify({userId})}:del))}/>)}
      </>}
      {area==='libraries'&&<>
        <p className="access-muted">{t("controlAdmin:member.libraries.intro",{name})}</p>
        <GroupedList>{overview.libraries.map(item=>{const current=access(item,libraryRole);return <CommandRow key={item.id} icon={<LibraryBig size={18}/>} label={item.name} sub={[current.role,current.source].filter(Boolean).join(" · ")} value={t("controlAdmin:member.design.manageAccess")} onClick={()=>setResource({kind:"library",item})}/>;})}</GroupedList>
        <MessageBox tone="info" title={t("controlAdmin:member.design.sources")}>{t("controlAdmin:member.design.directHint")}</MessageBox>
      </>}
      {area==='stories'&&<><p className="access-muted">{t("controlAdmin:member.family.storiesHint")}</p><GroupedList>{overview.collections.map(item=>{const current=access(item,roleForStory);return <CommandRow key={item.id} icon={<BookOpenText size={18}/>} label={item.name} sub={[current.role,current.source].filter(Boolean).join(" · ")} value={t("controlAdmin:member.design.manageAccess")} onClick={()=>setResource({kind:"story",item})}/>;})}</GroupedList>{!overview.collections.length&&<p className="access-muted">{t("controlAdmin:access.family.noCollections")}</p>}</>}
      {area==='family'&&<>
        <GroupedList title={t("controlAdmin:access.family.tree")} note={overview.tree.blockedBy.length?t("controlAdmin:access.family.blockedBy",{names:overview.tree.blockedBy.map(n=>n??t("controlAdmin:access.family.everyone")).join(", ")}):undefined}>
          <ToggleRow label={t("controlAdmin:access.family.seeTree")} sub={t(overview.tree.canSee?"controlAdmin:access.family.seesIt":"controlAdmin:access.blocked")} checked={!overview.tree.blocked} disabled={busy} onChange={canSee=>void write(()=>api(`/api/family-tree/viewers/${base}`,{method:"PUT",body:JSON.stringify({canSee})}))}/>
          {people&&<ToggleRow label={t("controlAdmin:access.family.living")} sub={overview.tree.seesLivingDetails&&!people.settings.showLivingDetails?t("controlAdmin:access.family.livingViaGroup"):t("controlAdmin:access.family.livingHint")} checked={people.settings.showLivingDetails} disabled={busy} onChange={showLivingDetails=>void write(()=>api(`/api/family-tree/viewers/${base}`,{method:"PUT",body:JSON.stringify({showLivingDetails})}))}/>}
        </GroupedList>
        <GroupedList title={t("controlAdmin:access.family.branches")}>{overview.branches.map(item=>{const current=access(item,role=>role==='deny'?t("family:tagAccess.roleBlocked"):t("family:tagAccess.roleEditor"));return <CommandRow key={item.id} label={item.name} sub={[current.role,current.source].filter(Boolean).join(" · ")} value={t("controlAdmin:member.design.manageAccess")} onClick={()=>setResource({kind:"branch",item})}/>;})}</GroupedList>
      </>}
      {area==='inbox'&&inbox&&<>
        <p className="access-muted">{t("controlAdmin:member.design.inboxHint")}</p>
        <MessageBox tone="info" title={t("controlAdmin:member.design.effective",{access:inboxEffective})}>{t("controlAdmin:member.design.inboxInherited")}</MessageBox>
        <GroupedList title={t("controlAdmin:member.design.inboxDirect")}><div role="radiogroup" aria-label={titles.inbox}>{(['','details','keep'] as const).map(level=><CheckRow key={level} label={level?t(`controlAdmin:appStorage.reviewers.levels.${level}`):t("controlAdmin:member.design.noDirect")} checked={inboxLevel(inbox)===level} disabled={busy} onSelect={()=>void write(()=>level?api("/api/storage/app-storage/parts/inbox/reviewers",body({level})):api(`/api/storage/app-storage/parts/inbox/reviewers/${base}`,del))}/>)}</div></GroupedList>
      </>}
      {area==='shared'&&<><p className="access-muted">{t("controlAdmin:member.shared.hint",{name})}</p><GroupedList>{overview.shares.map(item=><CommandRow key={item.id} icon={<Share2 size={18}/>} label={item.title??t("controlAdmin:access.shared.untitled")} sub={[item.from,new Date(item.createdAt).toLocaleDateString()].filter(Boolean).join(" · ")} value={t("controlAdmin:access.remove")} disabled={busy} onClick={()=>void write(()=>api(`/api/shares/user/${encodeURIComponent(item.id)}`,del))}/>)}</GroupedList>{!overview.shares.length&&<p className="access-muted">{t("controlAdmin:access.shared.emptyBody",{name})}</p>}</>}
      {area==='photos'&&people&&<>
        <GroupedList title={titles.photos}>
          <ToggleRow label={t("controlAdmin:access.photos.selfShow")} sub={people.self?t("controlAdmin:access.photos.selfHintLinked",{name,face:people.self.name}):t("controlAdmin:access.photos.selfHintUnlinked",{name})} checked={people.self?.showPhotos??false} disabled={busy||!people.self} onChange={showPhotos=>void write(()=>api(`/api/library/gallery/access/${base}/self`,{method:"PUT",body:JSON.stringify({personId:people.self!.personId,showPhotos})}))}/>
          {!people.self&&<NavRow label={t("controlAdmin:access.photos.selfLinkOnAccount")} href={memberHref(userId)}/>}
          <NavRow label={titles.people} value={t("controlAdmin:member.design.photosCount",{count:people.people.filter(item=>!item.self).length})} onClick={()=>setArea("people")}/>
          <NavRow label={titles.branches} value={t("controlAdmin:member.design.branchesCount",{count:people.branches.length})} onClick={()=>setArea("branches")}/>
        </GroupedList>
        <GroupedList title={t("controlAdmin:member.photos.galleryTitle")}><ToggleRow label={t("controlAdmin:access.photos.location")} sub={t("controlAdmin:access.photos.locationHint")} checked={people.settings.showLocation} disabled={busy} onChange={showLocation=>void write(()=>api(`/api/library/gallery/access/${base}/settings`,{method:"PUT",body:JSON.stringify({showLocation})}))}/></GroupedList>
        <p className="access-muted">{t("controlAdmin:access.photos.total",{count:people.photoCount,name})}</p>
        <GroupedList>{people.people.filter(item=>item.counts.toReview>0).map(item=><CommandRow key={item.id} label={item.name} sub={t("controlAdmin:access.photos.count",{count:item.counts.shared})} value={t("controlAdmin:access.photos.review",{count:item.counts.toReview})} onClick={()=>setResource({kind:"person",item})}/>)}</GroupedList>
      </>}
      {/* The people this member sees, in the shared Access box (on/off): Add searches
          People, the list holds only theirs. Given through a group or as themselves,
          a row is shown and changed elsewhere. */}
      {area==='people'&&people&&<>
        <p className="access-muted">{t("controlAdmin:access.photos.hint",{name})}</p>
        {!allPeople&&!error&&<p className="access-muted">{t("controlAdmin:access.loading")}</p>}
        <AccessControl
          roles={[]}
          busy={busy}
          addPlaceholder={t("controlAdmin:access.photos.addPeople")}
          subjectsHead={t("controlAdmin:access.photos.peopleHead")}
          emptyHint={t("controlAdmin:access.photos.none")}
          candidates={allPeople?{users:allPeople.map(person=>({id:person.id,name:person.name,sub:t("controlAdmin:access.photos.count",{count:person.photos})})),groups:[]}:undefined}
          members={people.people.filter(item=>item.direct).map(item=>({subjectType:"user" as const,subjectId:item.id,name:item.name,role:"",detail:personDetail(item.counts)}))}
          inherited={people.people.filter(item=>!item.direct).map(item=>({subjectId:item.id,name:item.name,detail:personDetail(item.counts),
            ...(item.self?{note:t("controlAdmin:access.photos.selfBadge"),state:t("controlAdmin:access.photos.selfState")}:{via:item.viaGroups.map(group=>group.name).join(", ")})}))}
          onGrant={(_type,personId)=>write(()=>api(`/api/library/gallery/people/${encodeURIComponent(personId)}/sharing/user/${encodeURIComponent(userId)}`,{method:"PUT"}))}
          onRevoke={(_type,personId)=>write(()=>api(`/api/library/gallery/people/${encodeURIComponent(personId)}/sharing/user/${encodeURIComponent(userId)}`,del))}
          showLegend={false}
        />
      </>}
      {area==='branches'&&people&&<GroupedList>{people.allBranches.map(item=>{const grant=people.branches.find(b=>b.id===item.id);return <CommandRow key={item.id} icon={<GitBranch size={18}/>} label={item.name} sub={grant?photoSource(grant.direct,grant.viaGroups):t("controlAdmin:access.none")} value={t("controlAdmin:member.design.manageAccess")} onClick={()=>setResource({kind:"branchPhotos",item})}/>;})}</GroupedList>}
      </div>
      <div className="modal-actions"><Button variant="secondary" disabled={busy} onClick={close}>{t("common:common.close")}</Button></div>
      {resource&&<MemberResourceDialog resource={resource} onClose={afterResource}/>}
    </Modal>}
  </div>;
}
