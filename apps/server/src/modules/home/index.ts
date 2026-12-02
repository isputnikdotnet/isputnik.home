// Home — the front page's ranked card feed. Cross-module product logic: it
// composes over the library, gallery and social loaders, so it lives beside
// them rather than inside any one of them.
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { parseQuery } from "../../core/shared.js";
import { loadHomeFeed, type HomeCard } from "./feed.js";
import { bookTypesOn, getSections } from "../../core/sections.js";
import { db } from "../../db.js";
import { queryGalleryTimeline } from "../library/gallery/catalog.js";
import { resolveGalleryBrowseLibraryIds } from "../library/gallery/catalog-scope.js";
import { EMPTY_GALLERY_FILTERS } from "../library/gallery/catalog-filters.js";
import { editionRepresentativeSql } from "../library/shared/catalog-core.js";
import { accessibleLibraryIds } from "../library/shared/library-access.js";
import { loadForYouRows } from "../social/for-you.js";
import { registerWhatsNewRoutes } from "./whats-new.js";
import { documentsLocked } from "../library/document/sealed/library.js";
import { documentsDue } from "../library/document/lifecycle.js";
import { ignoringLibraryHiders } from "../library/shared/library-network.js";

/** How many waiting rows the front page shows before "See all". */
const HOME_WAITING_ROWS = 3;

// All strings: a malformed date falls back to today below rather than failing.
const feedQuerySchema = z.object({
  date: z.string().optional(),
  lang: z.string().optional(),
  quoteCategory: z.string().optional(),
  quoteCategories: z.string().optional()
});

export async function homePlugin(app: FastifyInstance) {
  registerWhatsNewRoutes(app);

  // How much is in each digital library, for this person: the counts on the big
  // cards in Media and on Home. What a section's own page counts, in one request.
  app.get("/api/home/libraries", { preHandler: app.authenticate }, async (request) => {
    const user = request.user!;
    const on = new Set<string>(bookTypesOn());
    const books = (type: "audiobook" | "ebook") => {
      const libIds = on.has(type) ? [...accessibleLibraryIds(user.id, user.role, type)] : [];
      if (libIds.length === 0) return 0;
      return (db.prepare(`
        SELECT COUNT(*) AS n FROM library_items
        WHERE library_items.deleted_at IS NULL
          AND library_items.library_id IN (${libIds.map(() => "?").join(", ")})
          AND ${editionRepresentativeSql("library_items")}
      `).get(...libIds) as { n: number }).n;
    };
    const photos = getSections().gallery
      ? queryGalleryTimeline(user.id, resolveGalleryBrowseLibraryIds(user, []), {
        q: "", kinds: [], filters: EMPTY_GALLERY_FILTERS, sort: "added", limit: 1, offset: 0
      }).total
      : 0;
    // Documents: null when this person has no document library to open FROM HERE
    // (none granted, the section off, a linked display, or a request from outside
    // the home network) — the card is then not drawn at all, so nothing says that
    // documents exist.
    const documentLibraries = getSections().documents && request.sessionKind !== "device"
      ? [...accessibleLibraryIds(user.id, user.role, "document")]
      : [];
    const documents = documentLibraries.length === 0 ? null : (db.prepare(`
      SELECT COUNT(*) AS n FROM library_items
      JOIN document_items ON document_items.item_id = library_items.id AND document_items.status = 'available'
      WHERE library_items.deleted_at IS NULL
        AND library_items.library_id IN (${documentLibraries.map(() => "?").join(", ")})
    `).get(...documentLibraries) as { n: number }).n;
    // Locked (document encryption is set up and nobody has unlocked since the
    // last start): every document library is hidden, so the count above is null
    // for everyone. Someone who HAS a document library to open from here is told
    // so — the card stays, marked locked — or their papers would simply seem to
    // have gone. Someone with none still learns nothing.
    const documentsAreLocked = documents === null && getSections().documents && request.sessionKind !== "device" && documentsLocked()
      && ignoringLibraryHiders(() => accessibleLibraryIds(user.id, user.role, "document").size > 0);
    // Papers that expire within the reminder window or already have: a count on the
    // card, worked out now from what this person may open (never stored).
    const due = documents === null ? null : documentsDue(documentLibraries);
    const documentsDueCount = due ? due.expiring + due.expired : 0;
    return {
      audiobooks: books("audiobook"), ebooks: books("ebook"), photos, documents,
      ...(documentsDueCount > 0 ? { documentsDue: documentsDueCount } : {}),
      ...(documentsAreLocked ? { documentsLocked: true } : {})
    };
  });

  // `date` is the VIEWER'S local calendar date (the server may sit in another
  // timezone), same contract as the gallery memories endpoint. A malformed or
  // impossible one falls back to the server's local day.
  app.get("/api/home/feed", { preHandler: app.authenticate }, async (request, reply) => {
    const parsed = parseQuery(feedQuerySchema, request.query);
    if (parsed.error) {
      return reply.code(400).send({ error: "Invalid query", details: parsed.error });
    }
    const qp = parsed.data;
    let date = qp.date ?? "";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(new Date(`${date}T00:00:00Z`).getTime())) {
      const now = new Date();
      date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    }
    // lang + quoteCategory steer the quote of the day only: which language it
    // prefers, and which category the viewer last chose on the card itself.
    // What is waiting on this person rides with the feed: the first three rows
    // and the total, so Home shows them and links to the rest (docs/for-you-plan.md).
    const waiting = loadForYouRows(request.user!);
    return {
      waiting: waiting.slice(0, HOME_WAITING_ROWS),
      waitingTotal: waiting.length,
      cards: onlySectionsOn(loadHomeFeed(request.user!, date, {
        language: qp.lang,
        quoteCategory: qp.quoteCategory,
        // Comma-separated, and capped: a hand-built URL should not be able to
        // make the card evaluate an unbounded list of names.
        quoteCategories: (qp.quoteCategories ?? "")
          .split(",")
          .map((name) => name.trim())
          .filter(Boolean)
          .slice(0, 24)
      }))
    };
  });
}

// A card belongs to the section it opens; with that section switched off
// (core/sections.ts) the card is left out. The quote and the book batches of a
// type still on stay.
function onlySectionsOn(cards: HomeCard[]): HomeCard[] {
  const sections = getSections();
  return cards.filter((card) => {
    switch (card.type) {
      case "memory":
      case "photos_added":
      case "note":
      case "album":
      case "slideshow":
      case "person":
        return sections.gallery;
      case "story":
      case "story_update":
        return sections.stories;
      case "series_next":
        return card.item.kind === "ebook" ? sections.ebooks : sections.audiobooks;
      case "added_batch":
        // Counted within bookLibraryIds(), which already leaves out a type that is off.
        return sections.audiobooks || sections.ebooks;
      default:
        return true;
    }
  });
}
