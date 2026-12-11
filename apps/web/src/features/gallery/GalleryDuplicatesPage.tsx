import { useTranslation } from "react-i18next";
import { DashboardShell } from "../../app/DashboardShell";
import { useSession } from "../../app/SessionContext";
import { galleryHref } from "../../router";
import { PageBack } from "../../shared/useQueryPage";
import { DuplicateCleanupSection } from "../control/sections/duplicates/DuplicateCleanupSection";

// Duplicate cleanup for a manager of a photo library who isn't an admin (docs/library-
// ownership-duplicates-plan.md, part 3): the same page the control panel shows, over the
// libraries they manage, reached from the Gallery's "Find duplicates". Admins use the
// control panel's, where the rest of their tools are; this address works for them too.
export function GalleryDuplicatesPage() {
  const { t } = useTranslation(["common", "gallery"]);
  const { user } = useSession();
  return (
    <DashboardShell active="gallery">
      <section className="audiobook-main-page gallery-duplicates-page">
        <PageBack label={t("gallery:duplicates.back")} href={galleryHref("timeline")} />
        <DuplicateCleanupSection currentUser={user} standalone />
      </section>
    </DashboardShell>
  );
}
