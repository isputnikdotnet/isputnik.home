// The two "one path" rules of docs/personal-faces-plan.md ("Shared pieces"), checked over
// the server's source so a second path cannot appear unnoticed:
//   • a person's name is shown through people-names.ts (personNameSql / personNameFor),
//     which gives each viewer their own private name — never a raw gallery_people.name;
//   • faces are written only by the files that own each step (detect, group, assign,
//     adopt, clear) or carry faces along with their photo.
// A count that drops is good news: lower it here, so the rule stays tight.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const SRC = path.resolve(__dirname, "../src");

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === "migrations" ? [] : sourceFiles(full);
    return entry.name.endsWith(".ts") ? [full] : [];
  });
}

/** The file's code without its comment lines, keyed by its path under src/. */
function code(): Map<string, string> {
  return new Map(sourceFiles(SRC).map((file) => [
    path.relative(SRC, file).split(path.sep).join("/"),
    fs.readFileSync(file, "utf8").split(/\r?\n/).filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line)).join("\n")
  ]));
}

function counts(pattern: RegExp[]): Record<string, number> {
  const found: Record<string, number> = {};
  for (const [file, text] of code()) {
    const n = pattern.reduce((sum, re) => sum + (text.match(re) ?? []).length, 0);
    if (n > 0) found[file] = n;
  }
  return found;
}

describe("one path for person names", () => {
  it("reads gallery_people.name raw only where the family name is meant", () => {
    const raw = counts([
      /\b(?:gallery_people|gp\d?)\.name\b/g,
      /SELECT\b[^`"]*?\bname\b[^`"]*?\bFROM gallery_people\b/g
    ]);
    expect(raw).toEqual({
      // The helper itself: the family name beside a member's own.
      "modules/library/gallery/people-names.ts": 2,
      // The People list's familyName column, and the raw row (shown through personViewOf).
      "modules/library/gallery/people.ts": 2,
      // Sharing by person needs a family name (only a named person is shared or linked),
      // and its admin pages say whom — never a member's private label.
      "modules/library/gallery/people-access.ts": 4,
      // The activity log's wording: read by others, so the family name.
      "modules/library/gallery/people-access-routes.ts": 1,
      // Photo sharing for everyone (an admin page): whom each grant shares, by the family name.
      "modules/library/gallery/sharing-overview.ts": 1,
      // A tree person's link to a gallery person, shown to the tree's editors.
      "modules/familytree/persons.ts": 1
    });
  });
});

describe("one path for faces", () => {
  it("writes gallery_faces only from the files that own a step or carry faces with a photo", () => {
    const writers = Object.keys(counts([/\b(?:INSERT(?: OR \w+)? INTO|UPDATE(?: OR \w+)?|DELETE FROM) gallery_faces\b/g])).sort();
    expect(writers).toEqual([
      "modules/familytree/portraits.ts",                  // a portrait crop is never a face
      "modules/library/gallery/duplicates/absorb.ts",     // carries faces onto the kept copy
      "modules/library/gallery/faces/adopt.ts",           // a hand tag becomes the detected face
      "modules/library/gallery/faces/clear.ts",           // removes a library's faces
      "modules/library/gallery/faces/cluster.ts",         // groups faces into people
      "modules/library/gallery/faces/scanner.ts",         // detects faces
      "modules/library/gallery/faces/thumbnails.ts",      // redraws crops
      "modules/library/gallery/folder-move.ts",           // crops follow a moved folder
      "modules/library/gallery/move.ts",                  // crops follow a moved photo
      "modules/library/gallery/people.ts"                 // assignments by hand
    ]);
  });
});
