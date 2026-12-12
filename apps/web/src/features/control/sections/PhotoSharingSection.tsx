import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Images, UsersRound } from "lucide-react";
import { api } from "../../../api";
import { groupHref, memberHref } from "../../../router";
import { GroupedList, GroupedSearch, NavRow, initials } from "../../../shared/GroupedList";
import { MessageBox } from "../../../shared/MessageBox";
import { Pager } from "../../../shared/Pager";
import { SegmentedControl } from "../../../shared/SegmentedControl";
import { useDebouncedValue } from "../../../shared/useDebouncedValue";
import { PersonSharingModal } from "../../gallery/PersonSharingModal";
import { ControlSectionHead } from "../ControlSectionHead";

// Security & Members › User Management › Photo sharing: who sees photos of whom,
// for everyone at once (owner, 2026-12-11). A member's own window says whom THEY
// see; this finds a person shared too widely, or a member who sees nobody, a page
// at a time. It changes nothing itself: a person opens the same Access window as
// everywhere else, a member or group opens their own page at Photos of people.

type View = "people" | "members";
type PeopleFilter = "shared" | "unshared" | "review" | "linked" | "all";
type MembersFilter = "shared" | "unshared" | "all";
type Sort = "name" | "photos";

interface SeenBy {
  subjectType: "user" | "group";
  subjectId: string;
  name: string;
  through?: { kind: "branch"; name: string } | { kind: "self" };
}
interface PersonRow { id: string; name: string; photos: number; toReview: number; linkedUser: { id: string; name: string } | null; seenBy: SeenBy[] }
interface MemberRow { subjectType: "user" | "group"; id: string; name: string; people: number; branches: number; seesPeople: number; photos: number }
type Page =
  | { view: "people"; rows: PersonRow[]; total: number; facets: Record<PeopleFilter, number> }
  | { view: "members"; rows: MemberRow[]; total: number; facets: Record<MembersFilter, number> };

const PAGE_SIZE = 25;
const SHOWN_NAMES = 4;

export function PhotoSharingSection() {
  const { t } = useTranslation(["control", "controlAdmin"]);
  const [view, setView] = useState<View>("people");
  const [filter, setFilter] = useState<PeopleFilter | MembersFilter>("shared");
  const [sort, setSort] = useState<Sort>("name");
  const [query, setQuery] = useState("");
  const q = useDebouncedValue(query, 250);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Page | null>(null);
  const [error, setError] = useState("");
  const [person, setPerson] = useState<{ id: string; name: string } | null>(null);

  const load = useCallback(async () => {
    const params = new URLSearchParams({ view, filter, sort, q, offset: String((page - 1) * PAGE_SIZE), limit: String(PAGE_SIZE) });
    setData(await api<Page>(`/api/library/gallery/sharing-overview?${params}`));
    setError("");
  }, [view, filter, sort, q, page]);

  useEffect(() => {
    load().catch((err) => setError(err instanceof Error ? err.message : t("control:photoSharing.errors.load")));
  }, [load, t]);
  // A new search or filter starts again from the first page.
  useEffect(() => { setPage(1); }, [view, filter, sort, q]);

  const chooseView = (next: View) => { setView(next); setFilter("shared"); setData(null); };

  const seenByLine = (row: PersonRow) => {
    if (row.seenBy.length === 0) return t("control:photoSharing.seenByNone");
    const words = row.seenBy.slice(0, SHOWN_NAMES).map((entry) =>
      entry.through?.kind === "branch" ? t("control:photoSharing.viaBranch", { name: entry.name, branch: entry.through.name })
        : entry.through?.kind === "self" ? t("control:photoSharing.themselves", { name: entry.name })
          : entry.subjectType === "group" ? t("control:photoSharing.groupName", { name: entry.name })
            : entry.name);
    const rest = row.seenBy.length - SHOWN_NAMES;
    return t("control:photoSharing.seenBy", { names: [...words, ...(rest > 0 ? [t("control:photoSharing.more", { count: rest })] : [])].join(", ") });
  };
  const photosValue = (row: PersonRow) => [
    t("controlAdmin:access.photos.count", { count: row.photos }),
    row.toReview ? t("controlAdmin:access.photos.toReview", { count: row.toReview }) : ""
  ].filter(Boolean).join(" · ");

  const peopleFilters: PeopleFilter[] = ["shared", "unshared", "review", "linked", "all"];
  const membersFilters: MembersFilter[] = ["shared", "unshared", "all"];
  const filters = view === "people" ? peopleFilters : membersFilters;
  const facets: Partial<Record<string, number>> = data?.facets ?? {};
  const totalPages = data ? Math.max(1, Math.ceil(data.total / PAGE_SIZE)) : 1;

  return (
    <>
      <ControlSectionHead section="photoSharing" icon={<Images size={30} />} iconClassName="blue" description={t("control:photoSharing.description")} />
      {error && <MessageBox tone="error" title={t("control:photoSharing.errors.title")}>{error}</MessageBox>}
      <div className="grouped-page">
        <div className="photo-sharing-tools">
          <SegmentedControl<View> label={t("control:photoSharing.viewLabel")} value={view} onChange={chooseView}
            options={[{ value: "people", label: t("control:photoSharing.viewPeople") }, { value: "members", label: t("control:photoSharing.viewMembers") }]} />
          {view === "people" && (
            <SegmentedControl<Sort> label={t("control:photoSharing.sortLabel")} value={sort} onChange={setSort}
              options={[{ value: "name", label: t("control:photoSharing.sortName") }, { value: "photos", label: t("control:photoSharing.sortPhotos") }]} />
          )}
        </div>
        <GroupedSearch value={query} onChange={setQuery} label={t("control:photoSharing.searchLabel")}
          placeholder={view === "people" ? t("control:photoSharing.searchPeople") : t("control:photoSharing.searchMembers")} />
        <SegmentedControl<string> label={t("control:photoSharing.filterLabel")} value={filter} onChange={(next) => setFilter(next as PeopleFilter | MembersFilter)}
          options={filters.map((key) => ({ value: key, label: t(`control:photoSharing.filters.${key}`, { n: facets[key] ?? 0 }) }))} />

        {!data && !error && <p className="access-muted">{t("controlAdmin:access.loading")}</p>}
        {data?.view === "people" && (
          <GroupedList note={data.rows.length === 0 ? t("control:photoSharing.empty") : undefined}>
            {data.rows.map((row) => (
              <NavRow key={row.id} icon={initials(row.name)} iconShape="round" label={row.name}
                sub={[row.linkedUser ? t("control:photoSharing.isMember", { name: row.linkedUser.name }) : "", seenByLine(row)].filter(Boolean).join(" · ")}
                value={photosValue(row)} valueTone={row.toReview ? "warn" : undefined}
                onClick={() => setPerson({ id: row.id, name: row.name })} />
            ))}
          </GroupedList>
        )}
        {data?.view === "members" && (
          <GroupedList note={data.rows.length === 0 ? t("control:photoSharing.empty") : undefined}>
            {data.rows.map((row) => (
              <NavRow key={`${row.subjectType}:${row.id}`}
                icon={row.subjectType === "group" ? <UsersRound size={17} /> : initials(row.name)} iconShape="round"
                label={row.subjectType === "group" ? t("control:photoSharing.groupName", { name: row.name }) : row.name}
                sub={row.seesPeople === 0 ? t("control:photoSharing.seesNone")
                  : [t("control:photoSharing.sees", { count: row.seesPeople }), t("controlAdmin:access.photos.count", { count: row.photos })].join(" · ")}
                value={[row.people ? t("control:photoSharing.givenPeople", { count: row.people }) : "", row.branches ? t("controlAdmin:member.design.branchesCount", { count: row.branches }) : ""].filter(Boolean).join(" · ")}
                href={row.subjectType === "group" ? groupHref(row.id) : memberHref(row.id, "photos")} />
            ))}
          </GroupedList>
        )}
        {data && data.total > 0 && (
          <p className="access-muted">{t("control:photoSharing.range", { from: (page - 1) * PAGE_SIZE + 1, to: Math.min(page * PAGE_SIZE, data.total), total: data.total })}</p>
        )}
        <Pager page={page} totalPages={totalPages} onChange={setPage} />
      </div>
      {person && <PersonSharingModal person={person} onClose={() => { setPerson(null); void load().catch(() => undefined); }} />}
    </>
  );
}
