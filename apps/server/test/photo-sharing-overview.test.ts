// Security & Members › Photo sharing: who sees photos of whom, for everyone, a
// page at a time — by person and by member — and only for an admin.
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { db } from "../src/db.js";
import { setPersonGrant, setSelfLink } from "../src/modules/library/gallery/people-access.js";
import { sharingOverviewMembers, sharingOverviewPeople } from "../src/modules/library/gallery/sharing-overview.js";
import { galleryPeopleAccessRoutesPlugin } from "../src/modules/library/gallery/people-access-routes.js";
import { bootApp } from "./helpers/boot.js";
import { addToGroup, makeGroup, makeLibrary, makeUser, resetDb } from "./helpers/seed.js";

function item(id: string) {
  db.prepare("INSERT INTO library_items (id, library_id, type, folder_path, status, discovered_at) VALUES (?, 'fam', 'gallery', ?, 'ready', '2024-01-01T00:00:00Z')")
    .run(id, `${id}.jpg`);
}
function face(id: string, itemId: string, personId: string, assignment = "confirmed") {
  db.prepare(`
    INSERT INTO gallery_faces (id, item_id, person_id, box_x, box_y, box_w, box_h, assignment, source, thumb_storage_key)
    VALUES (?, ?, ?, 0.1, 0.1, 0.2, 0.2, ?, 'scan', ?)
  `).run(id, itemId, personId, assignment, `fam/${id}.webp`);
}

const page = { q: "", offset: 0, limit: 25 };

beforeEach(() => {
  resetDb();
  makeUser("admin", "admin");
  makeUser("cousin", "member");
  makeUser("aunt", "member");
  makeGroup("petrov", "admin");
  addToGroup("petrov", "aunt");
  makeLibrary("fam", { createdBy: "admin", type: "gallery", ownerId: "admin", ownerType: "user" });
  for (const [id, name] of [["ivan", "Ivan"], ["olga", "Olga"], ["anna", "Anna"], ["nameless", " "]]) {
    db.prepare("INSERT INTO gallery_people (id, name) VALUES (?, ?)").run(id, name);
  }
  item("p1"); item("p2"); item("p3");
  face("f1", "p1", "ivan");
  face("f2", "p2", "ivan");
  face("f3", "p3", "olga", "auto");
  setPersonGrant({ subjectType: "user", subjectId: "cousin" }, "ivan", true, "admin");
  setPersonGrant({ subjectType: "group", subjectId: "petrov" }, "ivan", true, "admin");
  setSelfLink("aunt", "anna", true, "admin");
});

describe("by person", () => {
  it("lists named people with who sees them, their photos and what waits for review", () => {
    const all = sharingOverviewPeople({ ...page, filter: "all", sort: "name" });
    expect(all.rows.map((row) => row.name)).toEqual(["Anna", "Ivan", "Olga"]);
    const ivan = all.rows.find((row) => row.id === "ivan")!;
    expect(ivan.photos).toBe(2);
    // Groups first, then people.
    expect(ivan.seenBy.map((entry) => `${entry.subjectType}:${entry.subjectId}`)).toEqual(["group:petrov", "user:cousin"]);
    const anna = all.rows.find((row) => row.id === "anna")!;
    expect(anna.linkedUser?.id).toBe("aunt");
    expect(anna.seenBy).toEqual([expect.objectContaining({ subjectId: "aunt", through: { kind: "self" } })]);
    expect(all.rows.find((row) => row.id === "olga")!.toReview).toBe(1);
    expect(all.facets).toEqual({ all: 3, shared: 2, unshared: 1, review: 1, linked: 1 });
  });

  it("filters, searches by who sees them, sorts and pages", () => {
    expect(sharingOverviewPeople({ ...page, filter: "unshared", sort: "name" }).rows.map((row) => row.id)).toEqual(["olga"]);
    const cousinName = (db.prepare("SELECT display_name FROM users WHERE id = 'cousin'").get() as { display_name: string }).display_name;
    expect(sharingOverviewPeople({ ...page, q: cousinName, filter: "all", sort: "name" }).rows.map((row) => row.id)).toEqual(["ivan"]);
    expect(sharingOverviewPeople({ ...page, filter: "all", sort: "photos" }).rows[0].id).toBe("ivan");
    const second = sharingOverviewPeople({ q: "", offset: 1, limit: 1, filter: "all", sort: "name" });
    expect(second).toMatchObject({ total: 3, rows: [{ id: "ivan" }] });
  });
});

describe("by member", () => {
  it("counts whom each member and group sees, groups and themselves included; admins are left out", () => {
    const { rows } = sharingOverviewMembers({ ...page, filter: "all" });
    expect(rows.map((row) => row.id)).toEqual(["petrov", ...["aunt", "cousin"].sort((a, b) => {
      const name = (id: string) => (db.prepare("SELECT display_name FROM users WHERE id = ?").get(id) as { display_name: string }).display_name;
      return name(a).localeCompare(name(b));
    })]);
    const aunt = rows.find((row) => row.id === "aunt")!;
    expect(aunt).toMatchObject({ people: 0, seesPeople: 2, photos: 2 });
    expect(rows.find((row) => row.id === "cousin")).toMatchObject({ people: 1, seesPeople: 1, photos: 2 });
    expect(rows.find((row) => row.id === "petrov")).toMatchObject({ subjectType: "group", people: 1, seesPeople: 1 });
  });
});

describe("over HTTP", () => {
  let app: FastifyInstance;
  let signIn: (userId: string) => Promise<string>;
  beforeEach(async () => { ({ app, signIn } = await bootApp({ plugins: [galleryPeopleAccessRoutesPlugin] })); });
  afterEach(async () => { await app.close(); });

  it("answers an admin and refuses a member", async () => {
    const ok = await app.inject({ method: "GET", url: "/api/library/gallery/sharing-overview?view=people&filter=shared", headers: { cookie: await signIn("admin") } });
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toMatchObject({ view: "people", total: 2 });
    const members = await app.inject({ method: "GET", url: "/api/library/gallery/sharing-overview?view=members&filter=bogus", headers: { cookie: await signIn("admin") } });
    expect(members.json()).toMatchObject({ view: "members", total: 3 });
    const refused = await app.inject({ method: "GET", url: "/api/library/gallery/sharing-overview", headers: { cookie: await signIn("cousin") } });
    expect(refused.statusCode).toBe(403);
  });
});
