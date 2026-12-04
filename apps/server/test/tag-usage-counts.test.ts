// Control panel › Tags reads how many things in each application wear a tag
// (tag-manage-list.ts). The page once read only library items, under the name
// `bookCount`, so a tag on a story or a person looked unused there. Prune always
// checked everything. These tests pin the counts and that prune removes only
// what nothing wears.
import { beforeEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { db } from "../src/db.js";
import { categoriesAdminPlugin } from "../src/modules/library/audiobook/categories-routes.js";
import { bootApp } from "./helpers/boot.js";
import { makeLibrary, makeUser, resetDb } from "./helpers/seed.js";

interface TagRow { id: string; name: string; uses: Record<string, number> }

let app: FastifyInstance;
let signIn: (userId: string) => Promise<string>;

function makeTag(id: string): string {
  db.prepare("INSERT INTO tags (id, key, display_name) VALUES (?, ?, ?)").run(id, id, id);
  return id;
}

function makeItem(id: string, libraryId: string, type: string, deleted = false): string {
  db.prepare("INSERT INTO library_items (id, library_id, type, folder_path, deleted_at) VALUES (?, ?, ?, ?, ?)")
    .run(id, libraryId, type, id, deleted ? new Date().toISOString() : null);
  return id;
}

function tag(tagId: string, entityType: string, entityId: string): void {
  db.prepare("INSERT INTO taggables (tag_id, entity_type, entity_id) VALUES (?, ?, ?)").run(tagId, entityType, entityId);
}

beforeEach(async () => {
  resetDb();
  makeUser("admin", "admin");
  makeUser("member");
  makeLibrary("books", { createdBy: "admin", type: "audiobook" });
  makeLibrary("photos", { createdBy: "admin", type: "gallery" });

  tag(makeTag("on-book"), "library_item", makeItem("book-1", "books", "audiobook"));
  tag(makeTag("on-photo"), "library_item", makeItem("photo-1", "photos", "gallery"));
  tag(makeTag("on-story"), "story", "story-1");
  tag(makeTag("on-person"), "family_tree_person", "person-1");
  tag(makeTag("on-deleted"), "library_item", makeItem("book-gone", "books", "audiobook", true));
  makeTag("unused");

  ({ app, signIn } = await bootApp({ plugins: [categoriesAdminPlugin] }));
});

async function listTags(): Promise<Record<string, TagRow>> {
  const response = await app.inject({ method: "GET", url: "/api/library/manage/tags", headers: { cookie: await signIn("admin") } });
  expect(response.statusCode).toBe(200);
  const rows = (response.json() as { tags: TagRow[] }).tags;
  return Object.fromEntries(rows.map((row) => [row.id, row]));
}

describe("tag usage counts", () => {
  it("counts each tag's uses per application", async () => {
    const tags = await listTags();
    const used = (id: string) => Object.fromEntries(Object.entries(tags[id].uses).filter(([, count]) => count > 0));
    expect(used("on-book")).toEqual({ audiobooks: 1 });
    expect(used("on-photo")).toEqual({ gallery: 1 });
    expect(used("on-story")).toEqual({ stories: 1 });
    expect(used("on-person")).toEqual({ familyTree: 1 });
    expect(used("on-deleted")).toEqual({});
    expect(used("unused")).toEqual({});
  });

  it("prunes only tags that neither count sees", async () => {
    const response = await app.inject({
      method: "POST", url: "/api/library/manage/tags/prune", payload: {}, headers: { cookie: await signIn("admin") }
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ pruned: 2, kept: 0 });
    expect(Object.keys(await listTags()).sort()).toEqual(["on-book", "on-person", "on-photo", "on-story"]);
  });

  it("is for admins only", async () => {
    const response = await app.inject({ method: "GET", url: "/api/library/manage/tags", headers: { cookie: await signIn("member") } });
    expect(response.statusCode).toBe(403);
  });
});
