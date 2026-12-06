// A relative who wrote books (docs/family-tree.md, "Relatives who wrote books"):
// the tree person and the book author are the same human, linked by an
// administrator. The link grants nothing — the books keep their libraries'
// access, the person keeps the tree's — it only lets each page point at the other.
import { db } from "../../db.js";
import type { FamilyTreePersonRow, PersonRow } from "../../db/rows.js";

export interface LinkedAuthor {
  id: string;
  name: string;
}

/** The authors a tree person is, by name. */
export function authorsOfTreePerson(personId: string): LinkedAuthor[] {
  return db.prepare(`
    SELECT people.id, people.name
    FROM family_tree_person_authors link
    JOIN people ON people.id = link.author_id
    WHERE link.person_id = ?
    ORDER BY people.name COLLATE NOCASE
  `).all(personId) as Pick<PersonRow, "id" | "name">[];
}

/** The tree person an author is, by the author's name: null when there is none. */
export function treePersonOfAuthor(authorName: string): Pick<FamilyTreePersonRow, "id" | "name"> | null {
  return (db.prepare(`
    SELECT persons.id, persons.name
    FROM people
    JOIN family_tree_person_authors link ON link.author_id = people.id
    JOIN family_tree_persons persons ON persons.id = link.person_id
    WHERE people.name = ?
  `).get(authorName) as Pick<FamilyTreePersonRow, "id" | "name"> | undefined) ?? null;
}

/** The author row for a name, or null when no book credits it. */
export function authorByName(authorName: string): Pick<PersonRow, "id" | "name"> | null {
  return (db.prepare("SELECT id, name FROM people WHERE name = ?").get(authorName) as Pick<PersonRow, "id" | "name"> | undefined) ?? null;
}

/** Link an author to a tree person. An author is one person at most, so a link
 *  it had to someone else moves here. */
export function linkAuthor(personId: string, authorId: string, byUserId: string): void {
  db.prepare(`
    INSERT INTO family_tree_person_authors (person_id, author_id, linked_by)
    VALUES (?, ?, ?)
    ON CONFLICT (author_id) DO UPDATE SET person_id = excluded.person_id, linked_by = excluded.linked_by,
      linked_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  `).run(personId, authorId, byUserId);
}

/** Undo a link; false when there was none. */
export function unlinkAuthor(personId: string, authorId: string): boolean {
  return db.prepare("DELETE FROM family_tree_person_authors WHERE person_id = ? AND author_id = ?").run(personId, authorId).changes > 0;
}

/** Merging author `fromId` into `intoId`: the link goes with the books, unless the
 *  author kept is already linked (then theirs stands). */
export function carryAuthorLink(fromId: string, intoId: string): void {
  db.prepare("UPDATE OR IGNORE family_tree_person_authors SET author_id = ? WHERE author_id = ?").run(intoId, fromId);
}
