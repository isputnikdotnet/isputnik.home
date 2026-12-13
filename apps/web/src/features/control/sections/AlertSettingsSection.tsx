import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { BellRing } from "lucide-react";
import { api } from "../../../api";
import { CommandRow, GroupedList, InputRow, ToggleRow } from "../../../shared/GroupedList";
import { MessageBox } from "../../../shared/MessageBox";
import { Modal } from "../../../shared/Modal";
import { Button } from "../../../shared/Button";
import { controlHref, followRoute } from "../../../router";
import { ControlSectionHead } from "../ControlSectionHead";
import type { AlertKind } from "../alerts/useAdminAlerts";

interface AlertSettings {
  digest: boolean;
  digestTime: string;
  releaseCheck: boolean;
  muted: AlertKind[];
}

/** The kinds an administrator may turn off, grouped as the list reads them. */
const GROUPS: { key: "groupSecurity" | "groupHealth" | "groupOther"; kinds: AlertKind[] }[] = [
  { key: "groupSecurity", kinds: ["ipBlocked", "ipBlockedForGood", "accountLocked", "mfaFailures", "newAdmin", "mfaDisabled", "remoteDeviceLinked", "documentsLocked"] },
  { key: "groupHealth", kinds: ["folderMissing", "folderSlow", "scanFailed", "backupFailed", "noBackup", "backupOld", "diskLow", "appDown", "appSecretRefused"] },
  { key: "groupOther", kinds: ["jobFailing", "sensitiveFound", "duplicatesFound", "newRelease"] }
];

// System Settings › Alerts (docs/admin-alerts-plan.md, A3): the daily email
// summary, the release check, and which alerts are raised at all. Each change
// saves at once, as on Notifications.
export function AlertSettingsSection() {
  const { t } = useTranslation(["controlDash", "common"]);
  const [settings, setSettings] = useState<AlertSettings | null>(null);
  const [mailConfigured, setMailConfigured] = useState(true);
  const [time, setTime] = useState("");
  const [loadError, setLoadError] = useState("");
  const [saveError, setSaveError] = useState("");
  const [saving, setSaving] = useState(false);
  const [choosing, setChoosing] = useState(false);

  useEffect(() => {
    api<{ settings: AlertSettings; mailConfigured: boolean }>("/api/admin/alerts/settings")
      .then((payload) => {
        setSettings(payload.settings);
        setTime(payload.settings.digestTime);
        setMailConfigured(payload.mailConfigured);
      })
      .catch((err) => setLoadError(err instanceof Error ? err.message : String(err)));
  }, []);

  const save = async (patch: Partial<AlertSettings>) => {
    if (!settings) return;
    const previous = settings;
    const next = { ...settings, ...patch };
    setSettings(next);
    setSaving(true);
    setSaveError("");
    try {
      const payload = await api<{ settings: AlertSettings; mailConfigured: boolean }>("/api/admin/alerts/settings", { method: "PUT", body: JSON.stringify(next) });
      setSettings(payload.settings);
      setTime(payload.settings.digestTime);
      setMailConfigured(payload.mailConfigured);
    } catch (err) {
      setSettings(previous);
      setTime(previous.digestTime);
      setSaveError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const commitTime = () => {
    if (!settings || time === settings.digestTime) return;
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
      setTime(settings.digestTime);
      return;
    }
    void save({ digestTime: time });
  };

  const toggleKind = (kind: AlertKind, raise: boolean) => {
    if (!settings) return;
    const muted = raise ? settings.muted.filter((entry) => entry !== kind) : [...settings.muted, kind];
    void save({ muted });
  };

  const emailHref = controlHref("email");

  return (
    <>
      <ControlSectionHead section="alertSettings" icon={<BellRing size={30} />} iconClassName="blue" description={t("controlDash:alerts.settings.description")} />
      <div className="grouped-page">
        {loadError && <MessageBox tone="error" title={t("controlDash:alerts.settings.loadFailed")}>{loadError}</MessageBox>}
        {saveError && <MessageBox tone="error" title={t("common:errors.unableToSave")}>{saveError}</MessageBox>}
        {settings && (
          <>
            {settings.digest && !mailConfigured && (
              <MessageBox tone="warning" title={t("controlDash:alerts.settings.noMailTitle")}>
                <a href={emailHref} onClick={(event) => followRoute(event, emailHref)}>{t("controlDash:alerts.settings.noMail")}</a>
              </MessageBox>
            )}
            <GroupedList title={t("controlDash:alerts.settings.digestTitle")} note={t("controlDash:alerts.settings.digestNote")}>
              <ToggleRow
                label={t("controlDash:alerts.settings.digestLabel")}
                sub={t("controlDash:alerts.settings.digestSub")}
                checked={settings.digest}
                disabled={saving}
                onChange={(next) => void save({ digest: next })}
              />
              {settings.digest && (
                <InputRow label={t("controlDash:alerts.settings.digestTime")} type="time" value={time} disabled={saving} onChange={setTime} onCommit={commitTime} />
              )}
            </GroupedList>

            <GroupedList title={t("controlDash:alerts.settings.releaseTitle")}>
              <ToggleRow
                label={t("controlDash:alerts.settings.releaseLabel")}
                sub={t("controlDash:alerts.settings.releaseSub")}
                checked={settings.releaseCheck}
                disabled={saving}
                onChange={(next) => void save({ releaseCheck: next })}
              />
            </GroupedList>

            <GroupedList title={t("controlDash:alerts.settings.mutedTitle")} note={t("controlDash:alerts.settings.mutedNote")}>
              <CommandRow
                label={t("controlDash:alerts.settings.mutedLabel")}
                sub={settings.muted.length === 0
                  ? t("controlDash:alerts.settings.mutedAll")
                  : t("controlDash:alerts.settings.mutedSome", { count: settings.muted.length })}
                value={t("controlDash:alerts.settings.mutedChange")}
                disabled={saving}
                onClick={() => setChoosing(true)}
              />
            </GroupedList>
          </>
        )}
      </div>

      {choosing && settings && (
        <Modal title={t("controlDash:alerts.settings.mutedDialog")} onClose={() => setChoosing(false)}>
          {GROUPS.map((group) => (
            <GroupedList key={group.key} title={t(`controlDash:alerts.settings.${group.key}`)}>
              {group.kinds.map((kind) => (
                <ToggleRow
                  key={kind}
                  label={t(`controlDash:alerts.name.${kind}`)}
                  checked={!settings.muted.includes(kind)}
                  disabled={saving}
                  onChange={(raise) => toggleKind(kind, raise)}
                />
              ))}
            </GroupedList>
          ))}
          <div className="modal-actions">
            <Button variant="primary" onClick={() => setChoosing(false)}>{t("controlDash:alerts.settings.done")}</Button>
          </div>
        </Modal>
      )}
    </>
  );
}
