// Relatives who wrote books (docs/family-tree.md, "Relatives who wrote books"):
// an administrator links a tree person to the authors they are; the profile lists
// them, the author page names the relative to whoever may see the tree, and a
// merge of two authors keeps the link.
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { db } from "../src/db.js";
import { createFamilyPerson } from "../src/modules/familytree/persons.js";
import { familyTreeRoutesPlugin } from "../src/modules/familytree/routes.js";
import { setTreeBlocked } from "../src/modules/familytree/tree-access.js";
import { audiobookPeoplePlugin } from "../src/modules/library/audiobook/people-routes.js";
import { bootApp } from "./helpers/boot.js";
import { makeUser, resetDb } from "./helpers/seed.js";

let app: FastifyInstance;
let signIn: (userId: string) => Promise<string>;
let posse: string;
let other: string;

beforeEach(async () => {
  resetDb();
  makeUser("admin", "admin");
  makeUser("sam", "member");
  makeUser("blocked", "member");
  db.prepare("INSERT INTO people (id, name) VALUES ('ru', 'Владимир Поссе'), ('en', 'Vladimir Posse'), ('x', 'Someone Else')").run();
  posse = createFamilyPerson({ name: "Владимир Посс", birthDate: "1864", deathDate: "1940" }, "admin").id;
  other = createFamilyPerson({ name: "Anna", birthDate: "1890", deathDate: "1970" }, "admin").id;
  setTreeBlocked({ subjectType: "user", subjectId: "blocked" }, true, "admin");
  ({ app, signIn } = await bootApp({ plugins: [familyTreeRoutesPlugin, audiobookPeoplePlugin] }));
});

afterEach(async () => { await app.close(); });

const link = async (personId: string, authorName: string, as = "admin") =>
  app.inject({ method: "POST", url: `/api/family-tree/persons/${personId}/authors`, headers: { cookie: await signIn(as) }, payload: { authorName } });
const profile = async (personId: string, as = "admin") =>
  (await app.inject({ method: "GET", url: `/api/family-tree/persons/${personId}`, headers: { cookie: await signIn(as) } })).json().person;
const authorPage = async (name: string, as: string) =>
  (await app.inject({ method: "GET", url: `/api/family-tree/authors/by-name?name=${encodeURIComponent(name)}`, headers: { cookie: await signIn(as) } })).json();

describe("a relative who wrote books", () => {
  it("is linked to every name they wrote under, and the profile lists them", async () => {
    expect((await link(posse, "Vladimir Posse")).json()).toEqual({ authors: [{ id: "en", name: "Vladimir Posse" }] });
    await link(posse, "vladimir posse"); // names match as the library does, case aside
    await link(posse, "Владимир Поссе");
    expect((await profile(posse)).authors).toEqual([{ id: "en", name: "Vladimir Posse" }, { id: "ru", name: "Владимир Поссе" }]);
    expect((await profile(other)).authors).toEqual([]);
  });

  it("names the relative on the author page to whoever may see the tree", async () => {
    await link(posse, "Vladimir Posse");
    expect(await authorPage("Vladimir Posse", "sam")).toEqual({ person: { id: posse, name: "Владимир Посс", restricted: false }, canLink: false });
    expect(await authorPage("Someone Else", "sam")).toEqual({ person: null, canLink: false });
    expect(await authorPage("Someone Else", "admin")).toEqual({ person: null, canLink: true });
    // Never offered for a name no book credits.
    expect(await authorPage("Nobody", "admin")).toEqual({ person: null, canLink: false });
    // Not to someone the tree is blocked for — and no 403 for them either.
    expect(await authorPage("Vladimir Posse", "blocked")).toEqual({ person: null, canLink: false });
  });

  it("is an author of one person at most: linking again moves it", async () => {
    await link(posse, "Vladimir Posse");
    await link(other, "Vladimir Posse");
    expect((await profile(posse)).authors).toEqual([]);
    expect((await profile(other)).authors).toEqual([{ id: "en", name: "Vladimir Posse" }]);
  });

  it("is linked and unlinked by an administrator only", async () => {
    expect((await link(posse, "Vladimir Posse", "sam")).statusCode).toBe(403);
    expect((await link(posse, "Nobody")).statusCode).toBe(404);
    expect((await link("missing", "Vladimir Posse")).statusCode).toBe(404);
    await link(posse, "Vladimir Posse");
    const unlink = async (as: string) =>
      app.inject({ method: "DELETE", url: `/api/family-tree/persons/${posse}/authors/en`, headers: { cookie: await signIn(as) } });
    expect((await unlink("sam")).statusCode).toBe(403);
    expect((await unlink("admin")).json()).toEqual({ authors: [] });
    expect((await unlink("admin")).statusCode).toBe(404);
  });

  it("goes with the author kept when two authors are merged, and with a deleted person", async () => {
    await link(posse, "Владимир Поссе");
    const merge = await app.inject({
      method: "POST", url: "/api/library/people/merge", headers: { cookie: await signIn("admin") },
      payload: { from: "Владимир Поссе", into: "Vladimir Posse" }
    });
    expect(merge.statusCode).toBe(200);
    expect((await profile(posse)).authors).toEqual([{ id: "en", name: "Vladimir Posse" }]);

    db.prepare("DELETE FROM family_tree_persons WHERE id = ?").run(posse);
    expect(db.prepare("SELECT COUNT(*) AS n FROM family_tree_person_authors").get()).toEqual({ n: 0 });
  });
});
