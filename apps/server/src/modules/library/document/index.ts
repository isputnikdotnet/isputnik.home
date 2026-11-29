import type { FastifyInstance } from "fastify";
import { documentRoutesPlugin } from "./routes.js";
import { startDocumentScanWorker } from "./scanner.js";
import { registerDocumentMediaType } from "./media-type.js";

// Documents: papers, as a media type under library/ (docs/documents-plan.md).
export async function documentPlugin(app: FastifyInstance) {
  registerDocumentMediaType();
  await app.register(documentRoutesPlugin);

  const stopWorker = startDocumentScanWorker();
  app.addHook("onClose", async () => {
    stopWorker();
  });
}
