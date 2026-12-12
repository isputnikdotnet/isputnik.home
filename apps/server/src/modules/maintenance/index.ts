// Maintenance — the Scheduled jobs page (recurring jobs: jobs-catalog.ts says which,
// scheduler.ts says when) and the Tasks page over the shared jobs queue (tasks-view.ts).
import type { FastifyInstance } from "fastify";
import { registerMaintenanceRoutes } from "./routes.js";
import { seedScheduledJobDefaults, startScheduledJobsWorker } from "./scheduler.js";

export async function maintenancePlugin(app: FastifyInstance) {
  registerMaintenanceRoutes(app);
  seedScheduledJobDefaults();
  // Again once every plugin is in: a module registered after this one (Videos)
  // brings its jobs through registerScheduledJobs(). Seeding never touches a row
  // that is already there.
  app.addHook("onReady", async () => { seedScheduledJobDefaults(); });
  const stopWorker = startScheduledJobsWorker();
  app.addHook("onClose", async () => { stopWorker(); });
}
