import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { db } from "../src/db.js";
import { matchFolderName, suggestedFolders } from "../src/modules/library/suggested-folders.js";
import { makeUser, resetDb } from "./helpers/seed.js";

// The first run's one-click folders (docs/application-setup-proposal.md): a folder
// is offered for the kind of library its name says it holds, and never when a
// library already uses it.

describe("matchFolderName", () => {
  it("reads a folder's name, whatever its case and spacing", () => {
    expect(matchFolderName("Photos")?.type).toBe("gallery");
    expect(matchFolderName("Audio Books")?.type).toBe("audiobook");
    expect(matchFolderName("audio_books")?.type).toBe("audiobook");
    expect(matchFolderName("Books")?.type).toBe("ebook");
    expect(matchFolderName("Документы")?.type).toBe("document");
    expect(matchFolderName("Movies")).toBeNull();
    expect(matchFolderName("MyBooksBackup")).toBeNull();
  });
});

describe("suggestedFolders", () => {
  let place: string;

  beforeEach(() => {
    resetDb();
    place = fs.mkdtempSync(path.join(os.tmpdir(), "suggested-"));
    for (const name of ["Photos", "Pictures", "Books", "Audio Books", "Documents", "Movies"]) fs.mkdirSync(path.join(place, name));
    fs.writeFileSync(path.join(place, "Photo"), "a file, not a folder");
  });

  afterEach(() => {
    fs.rmSync(place, { recursive: true, force: true });
  });

  it("offers the folders one level in whose names fit, best name first", async () => {
    const found = await suggestedFolders([place]);
    expect(found.gallery).toEqual([path.join(place, "Photos"), path.join(place, "Pictures")]);
    expect(found.ebook).toEqual([path.join(place, "Books")]);
    expect(found.audiobook).toEqual([path.join(place, "Audio Books")]);
    expect(found.document).toEqual([path.join(place, "Documents")]);
  });

  it("leaves out a folder a library already uses", async () => {
    const admin = makeUser("admin", "admin");
    db.prepare("INSERT INTO libraries (id, name, type, source_path, created_by, policy_json) VALUES ('L1', 'Photos', 'gallery', ?, ?, '{}')")
      .run(path.join(place, "Photos"), admin);
    const found = await suggestedFolders([place]);
    expect(found.gallery).toEqual([path.join(place, "Pictures")]);
  });

  it("finds nothing in a place that cannot be read", async () => {
    const found = await suggestedFolders([path.join(place, "not-there")]);
    expect(Object.values(found).flat()).toEqual([]);
  });
});
