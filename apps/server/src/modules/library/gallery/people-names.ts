// Which name a viewer sees for a person — the one answer to it (docs/personal-faces-plan.md,
// decisions 7–11, "Shared pieces").
//
// A person has a family name (gallery_people.name, '' while unnamed) and, for each member,
// an optional private name (gallery_person_private_names) nobody else sees. A viewer sees
// their own private name, else the family name. Every query that shows a person's name
// selects personNameSql(alias) instead of `alias.name`; a guard test
// (people-guards.test.ts) fails on a new raw read.
//
// The viewer comes from the request (core/viewer-context.ts) through a SQL function,
// gallery_name_viewer(), so module-level prepared statements need no extra parameter.
// It answers NULL — family names only — outside a request (jobs, activity details) and
// while an admin previews as someone: their private names are theirs, not the admin's.
// The function only reports who is asking; better-sqlite3 lets no function run a query
// of its own, so the lookup itself is plain SQL in the fragment.
import { nanoid } from "nanoid";
import { db } from "../../../db.js";
import { currentViewer, isPreviewing } from "../../../core/viewer-context.js";
import type { AuthUser } from "../../../core/permissions.js";
import type { GalleryPersonRow } from "../../../db/rows.js";

db.function("gallery_name_viewer", { deterministic: false }, () => (isPreviewing() ? null : currentViewer()?.id ?? null));

/** SQL for the name the current viewer sees for the gallery_people row `alias`. */
export function personNameSql(alias: string): string {
  return `COALESCE(${privateNameSql(alias)}, ${alias}.name)`;
}

/** SQL for the current viewer's private name for `alias`, or NULL. */
export function privateNameSql(alias: string): string {
  return `(SELECT pn.name FROM gallery_person_private_names pn WHERE pn.person_id = ${alias}.id AND pn.user_id = gallery_name_viewer())`;
}

/** SQL that is true when `alias` is called `?` by the current viewer — by their private
 *  name or by the family name (decision 11). Takes the name twice. */
export function personNamedSql(alias: string, op: "=" | "LIKE" = "="): string {
  const collate = op === "=" ? " COLLATE NOCASE" : "";
  return `(${alias}.name ${op} ?${collate} OR EXISTS (SELECT 1 FROM gallery_person_private_names pn WHERE pn.person_id = ${alias}.id AND pn.user_id = gallery_name_viewer() AND pn.name ${op} ?${collate}))`;
}

const nameForStmt = db.prepare(`SELECT ${personNameSql("gp")} AS name FROM gallery_people gp WHERE gp.id = ?`);

/** The name the current viewer sees for one person ('' while unnamed), or null for none. */
export function personNameFor(personId: string): string | null {
  return (nameForStmt.get(personId) as { name: string } | undefined)?.name ?? null;
}

export interface PersonNames {
  /** The family name; '' while the family has not named them. */
  familyName: string;
  /** This member's own name for them, or null. */
  privateName: string | null;
}

export function personNamesOf(userId: string, personId: string): PersonNames | null {
  const row = db.prepare(`
    SELECT gp.name AS family, pn.name AS private FROM gallery_people gp
    LEFT JOIN gallery_person_private_names pn ON pn.person_id = gp.id AND pn.user_id = ?
    WHERE gp.id = ?
  `).get(userId, personId) as { family: string; private: string | null } | undefined;
  return row ? { familyName: row.family, privateName: row.private } : null;
}

/** Give (or, with null or blank, take away) a member's private name for a person. A
 *  privately named person keeps their identity when faces are regrouped, as a named
 *  one does (decision 9), so it is marked curated. */
export function setPrivatePersonName(userId: string, personId: string, name: string | null): void {
  const trimmed = name?.trim() ?? "";
  db.transaction(() => {
    if (trimmed === "") {
      db.prepare("DELETE FROM gallery_person_private_names WHERE user_id = ? AND person_id = ?").run(userId, personId);
      return;
    }
    db.prepare(`
      INSERT INTO gallery_person_private_names (user_id, person_id, name) VALUES (?, ?, ?)
      ON CONFLICT(user_id, person_id) DO UPDATE SET name = excluded.name, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
    `).run(userId, personId, trimmed);
    db.prepare("UPDATE gallery_people SET curated = 1 WHERE id = ?").run(personId);
  })();
}

/** Carry private names from a person merged away onto the one that remains: a member's
 *  name on the target wins, theirs on the source is dropped (decision 10). Call inside
 *  the merge, before the source row is deleted. */
export function movePrivatePersonNames(sourceId: string, targetId: string): void {
  db.prepare(`
    INSERT OR IGNORE INTO gallery_person_private_names (user_id, person_id, name, updated_at)
    SELECT user_id, ?, name, updated_at FROM gallery_person_private_names WHERE person_id = ?
  `).run(targetId, sourceId);
}

/** A person `user` calls `name` — their private names first, then family names
 *  (case-insensitive) — or null. */
export function findPersonNamedFor(user: Pick<AuthUser, "id">, name: string): { id: string } | null {
  const trimmed = name.trim();
  const mine = db.prepare("SELECT person_id AS id FROM gallery_person_private_names WHERE user_id = ? AND name = ? COLLATE NOCASE")
    .get(user.id, trimmed) as { id: string } | undefined;
  if (mine) return mine;
  const family = db.prepare("SELECT id FROM gallery_people WHERE name = ? COLLATE NOCASE").get(trimmed) as Pick<GalleryPersonRow, "id"> | undefined;
  return family ?? null;
}

/** The person a typed name means for `user`: one they already call that, or a new one.
 *  `privately` (naming from their own personal library) makes the new person unnamed for
 *  the family and gives them `user`'s private name (the plan's "My name for this person"
 *  default); otherwise the name is the family name, as before. The one place a person is
 *  found or made from a typed name. */
export function resolvePersonByName(user: Pick<AuthUser, "id">, name: string, privately: boolean): { id: string; created: boolean } {
  const existing = findPersonNamedFor(user, name);
  if (existing) return { id: existing.id, created: false };
  const id = nanoid(16);
  db.prepare("INSERT INTO gallery_people (id, name) VALUES (?, ?)").run(id, privately ? "" : name.trim());
  if (privately) setPrivatePersonName(user.id, id, name);
  return { id, created: true };
}
