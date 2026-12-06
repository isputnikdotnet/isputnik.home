import { z } from "zod";
import type { FastifyInstance } from "fastify";
import { logActivity } from "../db.js";
import { parseBody } from "./shared.js";
import { isMailConfigured } from "./mail.js";
import {
  NOTIFICATION_SETTINGS_KEY,
  getNotificationSettings,
  setNotificationSettings,
  type NotificationSettings
} from "./notifications.js";

const notificationSchema = z.object({
  shareNotifications: z.boolean(),
  recommendationNotifications: z.boolean(),
  // Optional so a page from before it existed can still save the other two.
  documentReminders: z.boolean().default(true)
});

export async function notificationsPlugin(app: FastifyInstance) {
  // mailConfigured rides along on both replies: the page greys itself out
  // without it, and asking for it separately would let the two disagree.
  app.get("/api/config/notifications", { preHandler: app.requireAdmin }, async () => ({
    notifications: getNotificationSettings(),
    mailConfigured: isMailConfigured()
  }));

  app.put("/api/config/notifications", { preHandler: app.requireAdmin }, async (request, reply) => {
    const parsed = parseBody(notificationSchema, request.body);
    if (parsed.error) {
      return reply.code(400).send({ error: "Invalid notification settings", details: parsed.error });
    }

    // Switching something ON with nowhere to send it is refused rather than quietly
    // stored: a promise the server can't keep, which would start mailing the moment
    // someone configured SMTP months later. Only what changes from off to on counts —
    // document reminders are on by default, and a save that turns sharing OFF while
    // they stay on must still go through.
    const before = getNotificationSettings();
    const switchedOn = (parsed.data.shareNotifications && !before.shareNotifications)
      || (parsed.data.recommendationNotifications && !before.recommendationNotifications)
      || ((parsed.data.documentReminders ?? true) && !before.documentReminders);
    if (switchedOn && !isMailConfigured()) {
      return reply.code(400).send({ error: "Set up an email server first — there is nowhere to send notifications." });
    }

    const next: NotificationSettings = {
      shareNotifications: parsed.data.shareNotifications,
      recommendationNotifications: parsed.data.recommendationNotifications,
      documentReminders: parsed.data.documentReminders ?? true
    };
    setNotificationSettings(next, request.user!.id);

    logActivity({
      event: "config.notifications_updated",
      actorUserId: request.user!.id,
      targetType: "setting",
      targetId: NOTIFICATION_SETTINGS_KEY,
      detail: `Share notifications ${next.shareNotifications ? "on" : "off"}, send-to notifications ${next.recommendationNotifications ? "on" : "off"}, document reminders ${next.documentReminders ? "on" : "off"}.`,
      ipAddress: request.ip
    });

    return reply.send({ notifications: next, mailConfigured: isMailConfigured() });
  });
}
