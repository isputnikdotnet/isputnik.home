// Photo sharing, for everyone at once (Security & Members › User Management ›
// Photo sharing). A member's own window says whom THEY see; this says who sees
// whom across the household, a page at a time, so an admin can find a person
// shared too widely, or a member who sees nobody, without opening every member.
//
// Read-only: each row opens the same Access window that changes it (the person's,
// or the member's Photos of people). Grants are the rows people-access.ts keeps:
// a person given directly, a branch of the tree, and "photos of themselves".
import { db } from "../../../db.js";
import { EVERYONE_GROUP_ID, SYSTEM_ADMINS_GROUP_ID } from "../../../core/permissions.js";
import {
  BRANCH_GRANT_OBJECT, PERSON_GRANT_OBJECT, branchPeople, directBranchGrants, directPersonGrants,
  neverSharedLibraries, sharedPeopleFor, sharedPhotoCount
} from "./people-access.js";

type SubjectType = "user" | "group";

export interface SeenBy {
  subjectType: SubjectType;
  subjectId: string;
  name: string;
  /** How, when not given the person directly: a branch of the tree, or themselves. */
  through?: { kind: "branch"; name: string } | { kind: "self" };
}

export interface SharingPersonRow {
  id: string;
  name: string;
  /** Photos a grant of them shares now (a confirmed face, not kept out). */
  photos: number;
  /** Photos matched only automatically — what Review offers. */
  toReview: number;
  /** The account this person is, if any. */
  linkedUser: { id: string; name: string } | null;
  seenBy: SeenBy[];
}

export type PeopleFilter = "all" | "shared" | "unshared" | "review" | "linked";
export type PeopleSort = "name" | "photos";

export interface PageArgs { q: string; offset: number; limit: number }

function subjectNames(): { users: Map<string, string>; groups: Map<string, string> } {
  const users = new Map((db.prepare("SELECT id, display_name FROM users WHERE deleted_at IS NULL").all() as { id: string; display_name: string }[])
    .map((row) => [row.id, row.display_name]));
  const groups = new Map((db.prepare("SELECT id, name FROM user_groups").all() as { id: string; name: string }[])
    .map((row) => [row.id, row.name]));
  return { users, groups };
}

const nameOf = (names: ReturnType<typeof subjectNames>, type: SubjectType, id: string) =>
  (type === "user" ? names.users : names.groups).get(id) ?? null;

/** Every named person's counts, in one pass over the faces. */
function allPersonCounts(): Map<string, { photos: number; toReview: number }> {
  const rows = db.prepare(`
    SELECT person_id,
      COALESCE(SUM(confirmed = 1 AND excluded IS NULL), 0) AS photos,
      COALESCE(SUM(confirmed = 0 AND matched = 1 AND excluded IS NULL), 0) AS to_review
    FROM (
      SELECT f.person_id, f.item_id,
        MAX(f.assignment = 'confirmed') AS confirmed,
        MAX(f.assignment IN ('auto', 'suggested')) AS matched,
        (SELECT 1 FROM gallery_share_exclusions x WHERE x.item_id = f.item_id) AS excluded
      FROM gallery_faces f
      JOIN library_items li ON li.id = f.item_id AND li.deleted_at IS NULL
      WHERE f.person_id IS NOT NULL AND f.assignment != 'rejected'
        AND li.library_id NOT IN (SELECT value FROM json_each(?))
      GROUP BY f.person_id, f.item_id
    )
    GROUP BY person_id
  `).all(neverSharedLibraries()) as { person_id: string; photos: number; to_review: number }[];
  return new Map(rows.map((row) => [row.person_id, { photos: row.photos, toReview: row.to_review }]));
}

/** Who sees each person: direct grants, branches, and themselves. */
function seenByAll(names: ReturnType<typeof subjectNames>): Map<string, SeenBy[]> {
  const out = new Map<string, Map<string, SeenBy>>();
  const add = (personId: string, entry: SeenBy) => {
    const map = out.get(personId) ?? new Map<string, SeenBy>();
    const key = `${entry.subjectType}:${entry.subjectId}`;
    // Given directly says the most; a later "through" never replaces it.
    if (!map.has(key) || (map.get(key)!.through && !entry.through)) map.set(key, entry);
    out.set(personId, map);
  };
  const direct = db.prepare(`
    SELECT object_id, subject_type, subject_id FROM assignments WHERE object_type = ? AND role != 'deny'
  `).all(PERSON_GRANT_OBJECT) as { object_id: string; subject_type: SubjectType; subject_id: string }[];
  for (const row of direct) {
    const name = nameOf(names, row.subject_type, row.subject_id);
    if (name) add(row.object_id, { subjectType: row.subject_type, subjectId: row.subject_id, name });
  }
  const branches = db.prepare(`
    SELECT a.object_id, a.subject_type, a.subject_id, tags.display_name AS branch
    FROM assignments a JOIN tags ON tags.id = a.object_id
    WHERE a.object_type = ? AND a.role != 'deny'
  `).all(BRANCH_GRANT_OBJECT) as { object_id: string; subject_type: SubjectType; subject_id: string; branch: string }[];
  const reach = new Map<string, string[]>();
  for (const row of branches) {
    const name = nameOf(names, row.subject_type, row.subject_id);
    if (!name) continue;
    if (!reach.has(row.object_id)) reach.set(row.object_id, branchPeople(row.object_id));
    for (const personId of reach.get(row.object_id)!) {
      add(personId, { subjectType: row.subject_type, subjectId: row.subject_id, name, through: { kind: "branch", name: row.branch } });
    }
  }
  const selves = db.prepare("SELECT user_id, person_id FROM user_gallery_person WHERE show_photos = 1").all() as { user_id: string; person_id: string }[];
  for (const row of selves) {
    const name = names.users.get(row.user_id);
    if (name) add(row.person_id, { subjectType: "user", subjectId: row.user_id, name, through: { kind: "self" } });
  }
  const byName = (a: SeenBy, b: SeenBy) => (a.subjectType === b.subjectType ? a.name.localeCompare(b.name) : a.subjectType === "group" ? -1 : 1);
  return new Map([...out].map(([personId, map]) => [personId, [...map.values()].sort(byName)]));
}

const matches = (needle: string, ...values: string[]) => !needle || values.some((value) => value.toLocaleLowerCase().includes(needle));

export function sharingOverviewPeople(args: PageArgs & { filter: PeopleFilter; sort: PeopleSort }) {
  const names = subjectNames();
  const counts = allPersonCounts();
  const seen = seenByAll(names);
  const links = new Map((db.prepare("SELECT person_id, user_id FROM user_gallery_person").all() as { person_id: string; user_id: string }[])
    .filter((row) => names.users.has(row.user_id))
    .map((row) => [row.person_id, { id: row.user_id, name: names.users.get(row.user_id)! }]));
  // Named, not hidden: only a named person can be shared at all.
  const people = (db.prepare("SELECT id, name FROM gallery_people WHERE trim(name) != '' AND hidden = 0").all() as { id: string; name: string }[])
    .map((person): SharingPersonRow => ({
      id: person.id,
      name: person.name,
      photos: counts.get(person.id)?.photos ?? 0,
      toReview: counts.get(person.id)?.toReview ?? 0,
      linkedUser: links.get(person.id) ?? null,
      seenBy: seen.get(person.id) ?? []
    }));
  // A search reaches the people and those who see them ("who sees Sam's photos?").
  const needle = args.q.trim().toLocaleLowerCase();
  const found = people.filter((row) => matches(needle, row.name, ...row.seenBy.map((entry) => entry.name)));
  const test: Record<PeopleFilter, (row: SharingPersonRow) => boolean> = {
    all: () => true,
    shared: (row) => row.seenBy.length > 0,
    unshared: (row) => row.seenBy.length === 0,
    review: (row) => row.toReview > 0,
    linked: (row) => row.linkedUser != null
  };
  const facets = Object.fromEntries((Object.keys(test) as PeopleFilter[]).map((key) => [key, found.filter(test[key]).length])) as Record<PeopleFilter, number>;
  const rows = found.filter(test[args.filter]).sort((a, b) =>
    args.sort === "photos" ? b.photos - a.photos || a.name.localeCompare(b.name) : a.name.localeCompare(b.name));
  return { rows: rows.slice(args.offset, args.offset + args.limit), total: rows.length, facets };
}

export interface SharingMemberRow {
  subjectType: SubjectType;
  id: string;
  name: string;
  /** People given directly. */
  people: number;
  /** Branches of the tree given directly. */
  branches: number;
  /** For a member: people they see in all, groups and branches included. */
  seesPeople: number;
  /** Photos those people share now. */
  photos: number;
}

export type MembersFilter = "all" | "shared" | "unshared";

export function sharingOverviewMembers(args: PageArgs & { filter: MembersFilter }) {
  // Admins see every photo anyway; the household groups are not a rule anyone needs.
  const users = db.prepare("SELECT id, display_name AS name FROM users WHERE deleted_at IS NULL AND role != 'admin'").all() as { id: string; name: string }[];
  const groups = (db.prepare("SELECT id, name FROM user_groups").all() as { id: string; name: string }[])
    .filter((group) => group.id !== EVERYONE_GROUP_ID && group.id !== SYSTEM_ADMINS_GROUP_ID);
  const rows: SharingMemberRow[] = [
    ...groups.map((group) => {
      const subject = { subjectType: "group" as const, subjectId: group.id };
      const branches = directBranchGrants(subject);
      const seen = [...new Set([...directPersonGrants(subject), ...branches.flatMap((tagId) => branchPeople(tagId))])];
      return { subjectType: "group" as const, id: group.id, name: group.name, people: directPersonGrants(subject).length, branches: branches.length, seesPeople: seen.length, photos: sharedPhotoCount(seen) };
    }),
    ...users.map((user) => {
      const subject = { subjectType: "user" as const, subjectId: user.id };
      const seen = sharedPeopleFor({ id: user.id, role: "member" });
      return { subjectType: "user" as const, id: user.id, name: user.name, people: directPersonGrants(subject).length, branches: directBranchGrants(subject).length, seesPeople: seen.length, photos: sharedPhotoCount(seen) };
    })
  ];
  const needle = args.q.trim().toLocaleLowerCase();
  const found = rows.filter((row) => matches(needle, row.name));
  const test: Record<MembersFilter, (row: SharingMemberRow) => boolean> = {
    all: () => true,
    shared: (row) => row.seesPeople > 0,
    unshared: (row) => row.seesPeople === 0
  };
  const facets = Object.fromEntries((Object.keys(test) as MembersFilter[]).map((key) => [key, found.filter(test[key]).length])) as Record<MembersFilter, number>;
  const list = found.filter(test[args.filter])
    .sort((a, b) => (a.subjectType === b.subjectType ? a.name.localeCompare(b.name) : a.subjectType === "group" ? -1 : 1));
  return { rows: list.slice(args.offset, args.offset + args.limit), total: list.length, facets };
}
