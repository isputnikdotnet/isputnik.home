import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { logActivity } from "../../../../db.js";
import { isHomeRequest } from "../../../../core/security.js";
import { parseBody } from "../../../../core/shared.js";
import { resolveAppSecret } from "../../../apps/pairing.js";
import { enqueueDocumentTextScans, processDocumentTextQueue } from "./scanner.js";
import { documentHttpTrusted, documentTransport, setDocumentHttpTrust } from "./transport.js";

const URL = "/api/library/manage/document-ocr-connection";
const schema = z.object({ upstream: z.string().max(2000), allowHttp: z.boolean() }).strict();

export async function documentTransportRoutesPlugin(app: FastifyInstance) {
  const view = (request: FastifyRequest) => {
    const { upstream } = resolveAppSecret("faces");
    return { upstream, transport: documentTransport(upstream), allowHttp: documentHttpTrusted(upstream), here: isHomeRequest(request) };
  };

  app.get(URL, { preHandler: app.requireAdmin }, async (request) => view(request));
  app.put(URL, { preHandler: app.requireAdmin }, async (request, reply) => {
    if (!isHomeRequest(request)) return reply.code(403).send({ error: "The OCR connection is managed from the home network only." });
    const parsed = parseBody(schema, request.body);
    if (parsed.error) return reply.code(400).send({ error: "Choose whether to trust this HTTP connection." });
    const { upstream } = resolveAppSecret("faces");
    if (parsed.data.upstream !== upstream) return reply.code(409).send({ error: "The engine address changed. Reload this page before choosing whether to trust it." });
    if (parsed.data.allowHttp && documentTransport(upstream) !== "http") {
      return reply.code(400).send({ error: "Only an HTTP engine address needs this permission." });
    }
    setDocumentHttpTrust(parsed.data.allowHttp ? upstream : null, request.user!.id);
    logActivity({
      event: "documents.ocr.connection_changed", actorUserId: request.user!.id,
      targetType: "documents", targetId: "ocr",
      detail: parsed.data.allowHttp ? "HTTP document reading allowed for the current engine address" : "HTTP document reading refused",
      ipAddress: request.ip, userAgent: request.headers["user-agent"]
    });
    // Reading stopped at the refusal and dropped its waiting jobs, so what was
    // scanned meanwhile is read now rather than at the next scan.
    if (parsed.data.allowHttp && enqueueDocumentTextScans().length > 0) void processDocumentTextQueue();
    return view(request);
  });
}
