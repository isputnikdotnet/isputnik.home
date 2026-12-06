import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ArrowLeft, ArrowRight, Check, House, Images, Server, Smartphone } from "lucide-react";
import { api } from "../../../api";
import { controlHref, navigate, profileHref } from "../../../router";
import { Button } from "../../../shared/Button";
import { CheckChoice, ChoiceGroup } from "../../../shared/ChoiceGroup";
import { Field } from "../../../shared/Field";
import { MessageBox } from "../../../shared/MessageBox";
import { Modal } from "../../../shared/Modal";
import { SegmentedControl } from "../../../shared/SegmentedControl";
import { phoneAddress } from "../../profile/phoneAddress";
import { homeNetworkAddress } from "./homeAddress";
import type { StorageRoot } from "../types";

// Device Sync's setup wizard (docs/photo-sync-plan.md, "Setting it up"; mockup in
// docs/mockups/device-sync-setup/): the three things phone backup needs — where photos
// go, which networks may send them, what phones are told — asked once, in order, with
// why. Nothing is saved until the last step, so closing it leaves Device Sync as it
// was; every answer stays on Device Sync afterwards, where it can be changed. It ends
// on the admin's own phone: Profile › My library opens with Add a phone.

interface PersonalSettings {
  enabled: boolean;
  storageRootId: string | null;
  folder: string;
  who: "everyone" | "chosen";
  subjects: Array<{ type: "user" | "group"; id: string }>;
  sizeLimitGB: number | null;
}

interface SetupView {
  networks: Array<{ id: string; cidr: string }>;
  address: string | null;
  /** Where this browser is, when the server judges it at home; null otherwise. */
  here: { ip: string; range: string; listed: boolean } | null;
  trusted: Array<{ cidr: string; label: string | null }>;
}

type Limit = "none" | "100" | "250" | "custom";
type AddressMode = "each" | "one";

const STEPS = ["how", "where", "networks", "address", "done"] as const;
const BACKSLASH = String.fromCharCode(92);
const RANGE = /^[0-9a-f:.]+\/\d{1,3}$/i;

export function DeviceSyncSetup({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation(["controlAdmin", "common"]);
  const [step, setStep] = useState(0);
  const [view, setView] = useState<SetupView | null>(null);
  const [settings, setSettings] = useState<PersonalSettings | null>(null);
  const [roots, setRoots] = useState<StorageRoot[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  // The answers.
  const [personalOn, setPersonalOn] = useState(true);
  const [rootId, setRootId] = useState("");
  const [limit, setLimit] = useState<Limit>("100");
  const [customLimit, setCustomLimit] = useState("");
  const [homeOn, setHomeOn] = useState(true);
  const [trustedOn, setTrustedOn] = useState<string[]>([]);
  const [extra, setExtra] = useState("");
  const [mode, setMode] = useState<AddressMode>("each");
  const [addressText, setAddressText] = useState("");

  useEffect(() => {
    let live = true;
    Promise.all([
      api<SetupView>("/api/photo-sync/networks"),
      api<{ settings: PersonalSettings }>("/api/storage/personal-libraries").catch(() => null),
      api<{ roots: StorageRoot[] }>("/api/storage/roots").catch(() => ({ roots: [] as StorageRoot[] }))
    ]).then(([setup, personal, rootList]) => {
      if (!live) return;
      setView(setup);
      setRoots(rootList.roots);
      const current = personal?.settings ?? null;
      setSettings(current);
      // The location already holding the most libraries is the likely one.
      const found = [...rootList.roots].sort((a, b) => b.libraryCount - a.libraryCount)[0];
      setRootId(current?.storageRootId ?? found?.id ?? "");
      const gb = current?.sizeLimitGB;
      if (current && gb == null && current.enabled) setLimit("none");
      else if (gb === 100 || gb === 250) setLimit(String(gb) as Limit);
      else if (gb != null) { setLimit("custom"); setCustomLimit(String(gb)); }
      if (setup.address) { setMode("one"); setAddressText(setup.address); }
      else setAddressText(homeNetworkAddress() ?? "");
    }).catch((err) => { if (live) setError(err instanceof Error ? err.message : t("controlAdmin:phoneSyncPage.loadFailed")); });
    return () => { live = false; };
  }, [t]);

  const here = view?.here ?? null;
  const listed = new Set(view?.networks.map((network) => network.cidr) ?? []);
  const trusted = (view?.trusted ?? []).filter((network) => network.cidr !== here?.range);
  const foundId = roots && roots.length > 0 && Math.max(...roots.map((root) => root.libraryCount)) > 0
    ? [...roots].sort((a, b) => b.libraryCount - a.libraryCount)[0].id : null;
  const root = roots?.find((candidate) => candidate.id === rootId) ?? null;
  const folder = settings?.folder || "Personal";
  const sep = root?.path.includes(BACKSLASH) ? BACKSLASH : "/";
  const folderPath = root ? [root.path.replace(/[\\/]+$/, ""), ...folder.split(/[\\/]+/).filter(Boolean)].join(sep) : null;
  const limitGB = limit === "none" ? null : limit === "custom" ? Number(customLimit.replace(",", ".")) : Number(limit);
  const extraRange = extra.trim();

  /** The ranges the last step adds, each with its label. */
  const ranges: Array<{ cidr: string; label: string | null }> = [
    ...(here && homeOn ? [{ cidr: here.range, label: t("controlAdmin:deviceSync.setup.homeLabel") }] : []),
    ...trusted.filter((network) => trustedOn.includes(network.cidr)),
    ...(extraRange ? [{ cidr: extraRange, label: null }] : [])
  ];
  // Phones are told the admin's own address, read the way a member's setup card reads it.
  const preview = phoneAddress({ host: null, port: null, ssl: false, atHome: here != null });

  /** Why this step can't be left yet, if it can't. */
  const blocker = (): string => {
    const name = STEPS[step];
    if (name === "where" && personalOn) {
      if (!root) return t("controlAdmin:deviceSync.setup.needRoot");
      if (limit === "custom" && !(limitGB != null && Number.isFinite(limitGB) && limitGB > 0)) return t("controlAdmin:personalLibraries.badLimit");
    }
    if (name === "networks") {
      if (extraRange && !RANGE.test(extraRange)) return t("controlAdmin:deviceSync.setup.badRange");
      if (ranges.length === 0) return t("controlAdmin:deviceSync.setup.needNetwork");
    }
    if (name === "address" && mode === "one" && !addressText.trim()) return t("controlAdmin:deviceSync.setup.needAddress");
    return "";
  };

  const next = () => {
    const why = blocker();
    setError(why);
    if (!why) setStep((current) => current + 1);
  };
  const back = () => { setError(""); setStep((current) => Math.max(0, current - 1)); };

  const turnOn = async () => {
    setBusy(true);
    setError("");
    try {
      if (settings && (personalOn || settings.enabled)) {
        await api("/api/storage/personal-libraries/settings", {
          method: "PUT",
          body: JSON.stringify({ ...settings, enabled: personalOn, storageRootId: personalOn ? rootId : settings.storageRootId, sizeLimitGB: personalOn ? limitGB : settings.sizeLimitGB })
        });
      }
      for (const range of ranges) {
        if (listed.has(range.cidr)) continue;
        await api("/api/photo-sync/networks", { method: "POST", body: JSON.stringify({ cidr: range.cidr, label: range.label ?? "" }) });
      }
      const address = mode === "one" ? addressText.trim() : null;
      if (address !== (view?.address ?? null)) {
        await api("/api/photo-sync/address", { method: "PUT", body: JSON.stringify({ address }) });
      }
      navigate(`${profileHref("library")}?add=phone`);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("controlAdmin:phoneSync.updateFailed"));
      setBusy(false);
    }
  };

  const limitText = limitGB == null ? t("controlAdmin:deviceSync.setup.noLimitShort") : t("controlAdmin:deviceSync.setup.limitEach", { size: limitGB });
  const addressSummary = mode === "one"
    ? t("controlAdmin:deviceSync.setup.summaryOne", { address: addressText.trim() })
    : preview
      ? t("controlAdmin:deviceSync.setup.summaryEachYou", { host: preview.host, port: preview.port })
      : t("controlAdmin:deviceSync.setup.summaryEach");

  const body = () => {
    switch (STEPS[step]) {
      case "how":
        return (
          <>
            <div className="sync-setup-flow" aria-hidden="true">
              {([
                [<Smartphone key="i" size={22} />, "flowPhone", "flowPhoneSub"],
                [<House key="i" size={22} />, "flowHome", "flowHomeSub"],
                [<Server key="i" size={22} />, "flowServer", "flowServerSub"],
                [<Images key="i" size={22} />, "flowLibrary", "flowLibrarySub"]
              ] as const).map(([icon, title, sub], index) => (
                <div key={title} className={`sync-setup-flow-box${index === 1 ? " is-lock" : ""}`}>
                  {index > 0 && <ArrowRight className="sync-setup-flow-arrow" size={16} />}
                  {icon}
                  <strong>{t(`controlAdmin:deviceSync.setup.${title}`)}</strong>
                  <span>{t(`controlAdmin:deviceSync.setup.${sub}`)}</span>
                </div>
              ))}
            </div>
            <div className="sync-setup-facts">
              {(["Private", "Password", "Mobile", "Members"] as const).map((fact) => (
                <div key={fact}>
                  <strong>{t(`controlAdmin:deviceSync.setup.fact${fact}`)}</strong>
                  <span>{t(`controlAdmin:deviceSync.setup.fact${fact}Body`)}</span>
                </div>
              ))}
            </div>
          </>
        );
      case "where":
        return (
          <>
            <CheckChoice
              label={t("controlAdmin:deviceSync.setup.personalLabel")}
              description={t("controlAdmin:deviceSync.setup.personalBody")}
              badge={t("controlAdmin:deviceSync.setup.recommended")}
              checked={personalOn}
              onChange={setPersonalOn}
            />
            {personalOn && (
              <>
                {roots && roots.length === 0 ? (
                  <MessageBox tone="warning" title={t("controlAdmin:deviceSync.setup.noRootsTitle")}>
                    {t("controlAdmin:deviceSync.setup.noRootsBody")}{" "}
                    <a href={controlHref("storage")}>{t("controlAdmin:deviceSync.setup.noRootsLink")}</a>
                  </MessageBox>
                ) : (
                  <ChoiceGroup
                    legend={t("controlAdmin:deviceSync.setup.location")}
                    value={rootId}
                    onChange={setRootId}
                    options={(roots ?? []).map((candidate) => ({
                      value: candidate.id,
                      label: candidate.path,
                      description: candidate.libraryCount > 0
                        ? t("controlAdmin:deviceSync.setup.rootLibraries", { name: candidate.name, count: candidate.libraryCount })
                        : candidate.name,
                      badge: candidate.id === foundId ? t("controlAdmin:deviceSync.setup.found") : undefined
                    }))}
                  />
                )}
                {folderPath && <p className="sync-setup-hint">{t("controlAdmin:deviceSync.setup.folderNote")} <code>{folderPath}</code></p>}
                <div className="sync-setup-limit">
                  <span className="sync-setup-label">{t("controlAdmin:deviceSync.setup.limitLabel")}</span>
                  <SegmentedControl<Limit>
                    label={t("controlAdmin:deviceSync.setup.limitLabel")}
                    value={limit}
                    onChange={setLimit}
                    options={[
                      { value: "none", label: t("controlAdmin:deviceSync.setup.noLimit") },
                      { value: "100", label: "100 GB" },
                      { value: "250", label: "250 GB" },
                      { value: "custom", label: t("controlAdmin:deviceSync.setup.custom") }
                    ]}
                  />
                  {limit === "custom" && (
                    <Field label={t("controlAdmin:deviceSync.setup.customLabel")} type="number" min={1} value={customLimit} onChange={setCustomLimit} required={false} />
                  )}
                </div>
                <MessageBox tone="info" title={t("controlAdmin:deviceSync.setup.whyLimitTitle")}>{t("controlAdmin:deviceSync.setup.whyLimitBody")}</MessageBox>
              </>
            )}
          </>
        );
      case "networks":
        return (
          <>
            {here ? (
              <CheckChoice
                label={t("controlAdmin:deviceSync.setup.homeNetwork", { range: here.range })}
                description={t("controlAdmin:deviceSync.setup.homeNetworkBody", { ip: here.ip })}
                badge={t("controlAdmin:deviceSync.setup.youAreHere")}
                checked={homeOn || here.listed}
                disabled={here.listed}
                onChange={setHomeOn}
              />
            ) : (
              <MessageBox tone="info" title={t("controlAdmin:deviceSync.setup.notHomeTitle")}>{t("controlAdmin:deviceSync.setup.notHomeBody")}</MessageBox>
            )}
            {trusted.length > 0 && (
              <div className="sync-setup-group">
                <span className="sync-setup-label">{t("controlAdmin:deviceSync.setup.trustedLabel")}</span>
                {trusted.map((network) => (
                  <CheckChoice
                    key={network.cidr}
                    label={network.label ? `${network.label} · ${network.cidr}` : network.cidr}
                    checked={trustedOn.includes(network.cidr) || listed.has(network.cidr)}
                    disabled={listed.has(network.cidr)}
                    onChange={(on) => setTrustedOn((current) => on ? [...current, network.cidr] : current.filter((cidr) => cidr !== network.cidr))}
                  />
                ))}
              </div>
            )}
            <Field label={t("controlAdmin:deviceSync.setup.otherRange")} value={extra} onChange={setExtra} placeholder={t("controlAdmin:deviceSync.setup.otherRangePlaceholder")} required={false} />
            <MessageBox tone="info" title={t("controlAdmin:deviceSync.setup.separateTitle")}>{t("controlAdmin:deviceSync.setup.separateBody")}</MessageBox>
          </>
        );
      case "address":
        return (
          <>
            <ChoiceGroup<AddressMode>
              legend={t("controlAdmin:deviceSync.setup.addressLegend")}
              value={mode}
              onChange={setMode}
              options={[
                {
                  value: "each",
                  label: t("controlAdmin:deviceSync.setup.eachLabel"),
                  description: t("controlAdmin:deviceSync.setup.eachBody"),
                  badge: t("controlAdmin:deviceSync.setup.recommended"),
                  detail: preview ? (
                    <>
                    <p className="sync-setup-hint">{t("controlAdmin:deviceSync.setup.eachYou")}</p>
                    <dl className="sync-setup-preview">
                      <dt>{t("common:profile.phones.server")}</dt><dd><code>{preview.host}</code></dd>
                      <dt>{t("common:profile.phones.port")}</dt><dd><code>{preview.port}</code></dd>
                      <dt>{t("common:profile.phones.ssl")}</dt><dd><code>{preview.ssl ? t("common:profile.phones.sslOn") : t("common:profile.phones.sslOff")}</code></dd>
                    </dl>
                    </>
                  ) : <p className="sync-setup-hint">{t("controlAdmin:deviceSync.setup.eachNoPreview")}</p>
                },
                {
                  value: "one",
                  label: t("controlAdmin:deviceSync.setup.oneLabel"),
                  description: t("controlAdmin:deviceSync.setup.oneBody"),
                  detail: <Field label={t("controlAdmin:deviceSync.setup.oneField")} value={addressText} onChange={setAddressText} placeholder="http://192.168.2.10:4000" required={false} />
                }
              ]}
            />
            <MessageBox tone="info" title={t("controlAdmin:deviceSync.setup.domainTitle")}>{t("controlAdmin:deviceSync.setup.domainBody")}</MessageBox>
          </>
        );
      case "done":
        return (
          <>
            <ul className="sync-setup-summary">
              <li>
                <Check size={18} aria-hidden="true" />
                <strong>{t("controlAdmin:deviceSync.setup.summaryPersonal")}</strong>
                <span>{personalOn && folderPath ? t("controlAdmin:deviceSync.setup.summaryPersonalOn", { path: folderPath, limit: limitText }) : t("controlAdmin:deviceSync.setup.summaryPersonalOff")}</span>
              </li>
              <li>
                <Check size={18} aria-hidden="true" />
                <strong>{t("controlAdmin:deviceSync.setup.summaryNetworks")}</strong>
                <span>{ranges.map((range) => range.label ? `${range.label} ${range.cidr}` : range.cidr).join(", ")}</span>
              </li>
              <li>
                <Check size={18} aria-hidden="true" />
                <strong>{t("controlAdmin:deviceSync.setup.summaryAddress")}</strong>
                <span>{addressSummary}</span>
              </li>
            </ul>
            <div className="sync-setup-next">
              <strong>{t("controlAdmin:deviceSync.setup.nextTitle")}</strong>
              <span>{t("controlAdmin:deviceSync.setup.nextBody")}</span>
            </div>
            <p className="sync-setup-hint">{t("controlAdmin:deviceSync.setup.nextHint")}</p>
          </>
        );
    }
  };

  const name = STEPS[step];
  const last = step === STEPS.length - 1;
  return (
    <Modal
      title={t("controlAdmin:deviceSync.setup.title")}
      icon={<Smartphone size={18} />}
      surfaceClassName="sync-setup"
      busy={busy}
      onClose={onClose}
    >
      <aside className="sync-setup-rail">
        <ol>
          {STEPS.map((key, index) => (
            <li key={key} className={index === step ? "is-current" : index < step ? "is-done" : undefined} aria-current={index === step ? "step" : undefined}>
              <span className="sync-setup-dot" aria-hidden="true">{index < step ? <Check size={13} /> : index + 1}</span>
              <span>
                <strong>{t(`controlAdmin:deviceSync.setup.rail.${key}`)}</strong>
                <small>{t(`controlAdmin:deviceSync.setup.rail.${key}Sub`)}</small>
              </span>
            </li>
          ))}
        </ol>
        <p>{t("controlAdmin:deviceSync.setup.nothingSaved")}</p>
      </aside>
      <section className="sync-setup-main">
        <p className="sync-setup-step">{t("controlAdmin:deviceSync.setup.stepOf", { step: step + 1, total: STEPS.length })}</p>
        <h3>{t(`controlAdmin:deviceSync.setup.${name}Title`)}</h3>
        <p className="sync-setup-lead">{t(`controlAdmin:deviceSync.setup.${name}Lead`)}</p>
        {error && <MessageBox tone="error" title={last ? t("controlAdmin:deviceSync.setup.saveFailed") : t("controlAdmin:deviceSync.setup.cantContinue")}>{error}</MessageBox>}
        {view ? body() : !error && <p className="access-muted">{t("controlAdmin:access.loading")}</p>}
        <div className="sync-setup-actions">
          {step > 0 && <Button variant="text" onClick={back} disabled={busy}><ArrowLeft size={16} aria-hidden="true" /> {t("controlAdmin:deviceSync.setup.back")}</Button>}
          <span className="sync-setup-spacer" />
          <Button variant="secondary" onClick={onClose} disabled={busy}>{t("common:common.cancel")}</Button>
          {last
            ? <Button variant="primary" onClick={() => void turnOn()} disabled={busy || !view}>{busy ? t("controlAdmin:deviceSync.setup.turningOn") : t("controlAdmin:deviceSync.setup.turnOn")}</Button>
            : <Button variant="primary" onClick={next} disabled={!view}>{t("controlAdmin:deviceSync.setup.continue")} <ArrowRight size={16} aria-hidden="true" /></Button>}
        </div>
      </section>
    </Modal>
  );
}
