// Private names, F2 of docs/personal-faces-plan.md: one person record with a family name
// ('' while unnamed) and each member's own name for them, which nobody else ever sees.
// The same people are looked at here as their owner, another member, someone a person
// was shared with and an admin, on every surface that shows a name: the People list,
// a person's page, a photo, its faces, the filter facet, search, the people filter and
// For you's lists — and through the routes that name, rename and move people.
import type { FastifyInstance } from "fastify";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "../src/db.js";
import { runAsViewer } from "../src/core/viewer-context.js";
import type { AuthUser } from "../src/core/permissions.js";
import { resolveGalleryBrowseLibraryIds } from "../src/modules/library/gallery/catalog-scope.js";
import { galleryFacets, queryGalleryTimeline } from "../src/modules/library/gallery/catalog.js";
import { getGalleryAsset } from "../src/modules/library/gallery/catalog-asset.js";
import { EMPTY_GALLERY_FILTERS } from "../src/modules/library/gallery/catalog-filters.js";
import { getGalleryPersonPhotos, getGalleryPersonRow, listGalleryPeople, mergeGalleryPeople } from "../src/modules/library/gallery/people.js";
import {
  findPersonNamedFor, personNameFor, personNamesOf, resolvePersonByName, setPrivatePersonName
} from "../src/modules/library/gallery/people-names.js";
import { setPersonGrant } from "../src/modules/library/gallery/people-access.js";
import { galleryPeopleRoutesPlugin } from "../src/modules/library/gallery/people-routes.js";
import { galleryRoutesPlugin } from "../src/modules/library/gallery/routes.js";
import { bootApp } from "./helpers/boot.js";
import { grant, makeLibrary, makeUser, resetDb } from "./helpers/seed.js";

const mia: AuthUser = { id: "mia", role: "member" };       // owns the personal library, names privately
const dan: AuthUser = { id: "dan", role: "member" };       // reads the family library
const cousin: AuthUser = { id: "cousin", role: "member" }; // sees Anna only through a person grant
const admin: AuthUser = { id: "admin", role: "admin" };

function photo(id: string, libraryId: string): void {
  db.prepare("INSERT INTO library_items (id, library_id, type, folder_path, status, discovered_at) VALUES (?, ?, 'gallery', ?, 'ready', '2024-01-01T00:00:00Z')")
    .run(id, libraryId, `${id}.jpg`);
  db.prepare("INSERT INTO gallery_details (item_id, kind, relative_path, taken_at) VALUES (?, 'photo', ?, '2020-01-01T00:00:00Z')").run(id, `${id}.jpg`);
}

function face(id: string, itemId: string, personId: string): void {
  db.prepare(`INSERT INTO gallery_faces (id, item_id, person_id, box_x, box_y, box_w, box_h, assignment, source)
    VALUES (?, ?, ?, 0.1, 0.1, 0.2, 0.2, 'confirmed', 'scan')`).run(id, itemId, personId);
}

const libs = (user: AuthUser) => resolveGalleryBrowseLibraryIds(user, undefined);
const as = <T>(user: AuthUser, fn: () => T): T => runAsViewer(user, fn);
const peopleSeenBy = (user: AuthUser) => as(user, () => listGalleryPeople(libs(user)).map((p) => [p.id, p.name]));
const search = (user: AuthUser, q: string) =>
  as(user, () => queryGalleryTimeline(user.id, libs(user), { q, kinds: [], limit: 50, offset: 0 }).assets.map((a) => a.id).sort());
const filtered = (user: AuthUser, name: string) =>
  as(user, () => queryGalleryTimeline(user.id, libs(user), { q: "", kinds: [], limit: 50, offset: 0, filters: { ...EMPTY_GALLERY_FILTERS, people: [name] } })
    .assets.map((a) => a.id).sort());

beforeEach(() => {
  resetDb();
  makeUser("admin", "admin");
  makeUser("mia");
  makeUser("dan");
  makeUser("cousin");
  makeLibrary("family", { createdBy: "admin", type: "gallery" });
  grant("user", "mia", "family", "viewer");
  grant("user", "dan", "family", "viewer");
  grant("user", "admin", "family", "manager");
  makeLibrary("mine", { createdBy: "admin", type: "gallery" });
  db.prepare("UPDATE libraries SET personal_user_id = 'mia', owner_id = 'mia', owner_type = 'user' WHERE id = 'mine'").run();

  db.prepare("INSERT INTO gallery_people (id, name) VALUES ('anna', 'Anna'), ('stranger', '')").run();
  photo("f1", "family");
  photo("m1", "mine");
  face("fa1", "f1", "anna");
  face("fa2", "m1", "stranger");
  // Mia calls Anna "Granny", and names the stranger in her own photo "Mom".
  setPrivatePersonName("mia", "anna", "Granny");
  setPrivatePersonName("mia", "stranger", "Mom");
});

describe("which name each viewer sees", () => {
  it("shows the owner her own names and everyone else the family's", () => {
    expect(peopleSeenBy(mia)).toEqual(expect.arrayContaining([["anna", "Granny"], ["stranger", "Mom"]]));
    expect(peopleSeenBy(dan)).toEqual([["anna", "Anna"]]);
    expect(peopleSeenBy(admin)).toEqual([["anna", "Anna"]]);

    const list = as(mia, () => listGalleryPeople(libs(mia))).find((p) => p.id === "anna")!;
    expect(list).toMatchObject({ name: "Granny", familyName: "Anna", privateName: "Granny" });
    expect(as(dan, () => listGalleryPeople(libs(dan)))[0]).toMatchObject({ name: "Anna", familyName: "Anna", privateName: null });
  });

  it("names the person's page, the photo and its faces per viewer", () => {
    expect(as(mia, () => getGalleryPersonPhotos("mia", libs(mia), "anna", 10, 0))?.person.name).toBe("Granny");
    expect(as(dan, () => getGalleryPersonPhotos("dan", libs(dan), "anna", 10, 0))?.person).toMatchObject({ name: "Anna", privateName: null });

    const miaPhoto = as(mia, () => getGalleryAsset("mia", libs(mia), "f1"))!;
    expect(miaPhoto.people.map((p) => p.name)).toEqual(["Granny"]);
    expect(miaPhoto.faces.map((f) => f.personName)).toEqual(["Granny"]);
    const danPhoto = as(dan, () => getGalleryAsset("dan", libs(dan), "f1"))!;
    expect(danPhoto.people.map((p) => p.name)).toEqual(["Anna"]);
    expect(danPhoto.faces.map((f) => f.personName)).toEqual(["Anna"]);
  });

  it("offers each viewer their own names in the people filter, and finds by them", () => {
    expect(as(mia, () => galleryFacets(libs(mia))).people).toEqual(expect.arrayContaining(["Granny", "Mom"]));
    expect(as(dan, () => galleryFacets(libs(dan))).people).toEqual(["Anna"]);

    // A private name finds for its owner only; the family name finds for everyone.
    expect(search(mia, "Granny")).toEqual(["f1"]);
    expect(search(mia, "Anna")).toEqual(["f1"]);
    expect(search(dan, "Granny")).toEqual([]);
    expect(filtered(mia, "Mom")).toEqual(["m1"]);
    expect(filtered(dan, "Granny")).toEqual([]);
    expect(filtered(dan, "Anna")).toEqual(["f1"]);
  });

  it("counts and opens only what each viewer may see of a personal library", () => {
    // Anna is also in Mia's own photo: Mia counts both, everyone else the family one.
    face("fa3", "m1", "anna");
    const count = (user: AuthUser) => as(user, () => listGalleryPeople(libs(user))).find((p) => p.id === "anna")?.faceCount;
    expect(count(mia)).toBe(2);
    expect(count(dan)).toBe(1);
    expect(count(admin)).toBe(1);
    expect(as(dan, () => getGalleryPersonPhotos("dan", libs(dan), "anna", 10, 0))?.assets.map((a) => a.id)).toEqual(["f1"]);
    // Someone only in Mia's photos has no page for anyone else, admins included.
    expect(as(dan, () => getGalleryPersonPhotos("dan", libs(dan), "stranger", 10, 0))?.total ?? 0).toBe(0);
    expect(as(admin, () => getGalleryPersonPhotos("admin", libs(admin), "stranger", 10, 0, true))?.total ?? 0).toBe(0);
    expect(as(dan, () => getGalleryAsset("dan", libs(dan), "m1"))).toBeNull();
  });

  it("shows the family name outside a request and to a grant recipient", () => {
    expect(runAsViewer(null, () => personNameFor("anna"))).toBe("Anna");
    expect(as(mia, () => personNameFor("anna"))).toBe("Granny");
    setPersonGrant({ subjectType: "user", subjectId: "cousin" }, "anna", true, "admin");
    expect(peopleSeenBy(cousin)).toEqual([["anna", "Anna"]]);
    // Someone known only by a private name cannot be shared: there is no family name.
    expect(setPersonGrant({ subjectType: "user", subjectId: "cousin" }, "stranger", true, "admin")).toBe(false);
  });
});

describe("naming and keeping names", () => {
  it("a private name keeps an unnamed group (curated), and empty takes it away", () => {
    expect(getGalleryPersonRow("stranger")).toBeTruthy();
    expect((db.prepare("SELECT curated FROM gallery_people WHERE id = 'stranger'").get() as { curated: number }).curated).toBe(1);
    setPrivatePersonName("mia", "anna", "");
    expect(personNamesOf("mia", "anna")).toEqual({ familyName: "Anna", privateName: null });
  });

  it("finds by the member's own names first, and names privately in a personal library", () => {
    expect(findPersonNamedFor(mia, "granny")?.id).toBe("anna");
    expect(findPersonNamedFor(dan, "granny")).toBeNull();
    const made = resolvePersonByName(dan, "Uncle Bo", true);
    expect(made.created).toBe(true);
    expect(getGalleryPersonRow(made.id)?.name).toBe("");
    expect(as(dan, () => personNameFor(made.id))).toBe("Uncle Bo");
    expect(as(mia, () => personNameFor(made.id))).toBe("");
    // Named for the family elsewhere, and found again rather than made twice.
    const family = resolvePersonByName(dan, "Aunt Vi", false);
    expect(getGalleryPersonRow(family.id)?.name).toBe("Aunt Vi");
    expect(resolvePersonByName(mia, "aunt vi", true)).toEqual({ id: family.id, created: false });
  });

  it("carries private names through a merge; the target's own name wins", () => {
    db.prepare("INSERT INTO gallery_people (id, name) VALUES ('anna2', 'Anna B')").run();
    setPrivatePersonName("dan", "anna2", "Nana");
    setPrivatePersonName("mia", "anna2", "Other");
    expect(mergeGalleryPeople("anna2", "anna")).toBe(true);
    expect(personNamesOf("dan", "anna")?.privateName).toBe("Nana");
    expect(personNamesOf("mia", "anna")?.privateName).toBe("Granny");
    expect(db.prepare("SELECT COUNT(*) n FROM gallery_person_private_names WHERE person_id = 'anna2'").get()).toEqual({ n: 0 });
  });
});

describe("the routes", () => {
  let app: FastifyInstance;
  let signIn: (userId: string) => Promise<string>;
  beforeEach(async () => {
    ({ app, signIn } = await bootApp({ plugins: [galleryRoutesPlugin, galleryPeopleRoutesPlugin] }));
  });

  it("lets a member keep a private name for someone they see, but not rename them for the family", async () => {
    const cookie = await signIn("dan");
    const mine = await app.inject({ method: "PATCH", url: "/api/library/gallery/people/anna", headers: { cookie }, payload: { privateName: "Aunt Anna" } });
    expect(mine.statusCode).toBe(200);
    expect(mine.json().person).toMatchObject({ name: "Aunt Anna", familyName: "Anna", privateName: "Aunt Anna" });
    const family = await app.inject({ method: "PATCH", url: "/api/library/gallery/people/anna", headers: { cookie }, payload: { name: "Ann" } });
    expect(family.statusCode).toBe(403);
    // Someone only in Mia's personal library is not Dan's to name.
    const hidden = await app.inject({ method: "PATCH", url: "/api/library/gallery/people/stranger", headers: { cookie }, payload: { privateName: "X" } });
    expect(hidden.statusCode).toBe(404);
    expect(personNamesOf("dan", "stranger")?.privateName).toBeNull();

    const list = await app.inject({ method: "GET", url: "/api/library/gallery/people", headers: { cookie: await signIn("mia") } });
    expect(list.json().people.find((p: { id: string }) => p.id === "anna").name).toBe("Granny");
  });

  it("tags a photo in the owner's personal library with her private name, never a family one", async () => {
    const cookie = await signIn("mia");
    const tagged = await app.inject({ method: "POST", url: "/api/library/gallery/assets/m1/people", headers: { cookie }, payload: { name: "Dad" } });
    expect(tagged.statusCode).toBeLessThan(300);
    const dad = db.prepare("SELECT person_id FROM gallery_person_private_names WHERE user_id = 'mia' AND name = 'Dad'").get() as { person_id: string };
    expect(getGalleryPersonRow(dad.person_id)?.name).toBe("");
    const log = db.prepare("SELECT detail FROM activity_logs WHERE detail LIKE '%Dad%'").all();
    expect(log).toEqual([]);
  });
});
