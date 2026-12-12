// Videos' two rows on Infrastructure › Scheduled jobs. The work is the engine's —
// it scans the folders and keeps the catalog — so each job is one call to it, made
// in the system identity, and the summary is what the engine answered. Videos is
// not a media type here (its libraries live in the engine), so the jobs come in
// through registerScheduledJobs(), not the media-type registry.
//
// Before these, a film or episode copied into a video folder appeared only after
// an admin pressed Rescan (the engine has no timer for scans and watches no
// folder), and the engine's daily tidy ran at whatever hour its container started.
import { registerScheduledJobs, type ScheduledJobDef } from "../../maintenance/jobs-catalog.js";
import type { EngineClient } from "./engine.js";
import { listVideoLibraries } from "./libraries.js";

/** The engine that first answers POST /admin/maintenance/sweep. */
export const SWEEP_ENGINE_VERSION = "0.43.0";

export interface EngineSweep {
  events: number;
  libraries: number;
  orphans: number;
  kept: number;
}

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

export function videoScheduledJobs(engine: EngineClient, configured: () => boolean): ScheduledJobDef[] {
  return [
    {
      key: "scan_video_libraries",
      label: "Scan video libraries",
      description: "Ask the video app to look for new, changed, or removed films and episodes in every video library. Details from TMDB and Keep ready's new episodes follow each scan. Without it, new files appear only after Rescan on the library.",
      category: "videos",
      defaultEnabled: true,
      defaultFrequency: "daily",
      defaultTime: "02:30",
      randomizeDefaultTime: true,
      run: async () => {
        if (!configured()) return "The video app is not set up — nothing to scan.";
        const libraries = listVideoLibraries();
        if (libraries.length === 0) return "There are no video libraries to scan.";
        const failed: string[] = [];
        let lastError = "";
        // One at a time: the engine queues scans anyway, and a refusal names its library.
        for (const library of libraries) {
          try {
            await engine.call("POST", `/admin/libraries/${library.id}/scan`, { requestId: `home-scheduled-scan-${library.id}` });
          } catch (err) {
            failed.push(library.name);
            lastError = err instanceof Error ? err.message : String(err);
          }
        }
        const asked = libraries.length - failed.length;
        if (asked === 0) throw new Error(`The video app could not scan any library: ${lastError}`);
        const done = `Asked the video app to scan ${plural(asked, "library", "libraries")}.`;
        return failed.length === 0 ? done : `${done} It refused ${failed.join(", ")}: ${lastError}`;
      }
    },
    {
      key: "tidy_video_app",
      label: "Tidy the video app",
      description: "Let the video app forget what it no longer needs: events past their days, libraries detached for over 30 days, records of files that are gone, and kept video unused past its Retention. Film sets and cast & crew are worked out again. While this is off the video app does none of it.",
      category: "videos",
      defaultEnabled: true,
      defaultFrequency: "daily",
      defaultTime: "04:15",
      run: async () => {
        if (!configured()) return "The video app is not set up — nothing to tidy.";
        let result: EngineSweep;
        try {
          result = await engine.call<EngineSweep>("POST", "/admin/maintenance/sweep", { requestId: "home-scheduled-sweep" });
        } catch (err) {
          // An engine before the endpoint answers 404 and keeps tidying on its own timer.
          if (err instanceof Error && "status" in err && err.status === 404) {
            throw new Error(`The video app is older than ${SWEEP_ENGINE_VERSION} and tidies itself once a day at the hour it started. Update it to run this on this schedule.`, { cause: err });
          }
          throw err;
        }
        return `Removed ${plural(result.events, "old event", "old events")}, ${plural(result.libraries, "detached library", "detached libraries")}, ${plural(result.orphans, "record", "records")} of missing files and ${plural(result.kept, "kept video", "kept videos")}.`;
      }
    }
  ];
}

export function registerVideoScheduledJobs(engine: EngineClient, configured: () => boolean): void {
  registerScheduledJobs(videoScheduledJobs(engine, configured));
}
