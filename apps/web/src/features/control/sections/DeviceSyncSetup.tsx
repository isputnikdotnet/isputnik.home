import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ArrowLeft, ArrowRight, Check, House, Images, Plus, Server, Smartphone, X } from "lucide-react";
import { api } from "../../../api";
import { controlHref, navigate, profileHref } from "../../../router";
import { Button } from "../../../shared/Button";
import { isRange, rangeCovers } from "../../../shared/cidr";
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
  networks: Array<{ id: string; cidr: string; label: string | null }>;
  address: string | null;
  /** Where this browser is, when the server judges it at home; null otherwise. */
  here: { ip: string; range: string; listed: boolean } | null;
  trusted: Array<{ cidr: string; label: string | null }>;
}

type Limit = "none" | "100" | "250" | "custom";
type AddressMode = "each" | "one";

/** One network the networks step offers: this browser's, a trusted one, or one typed. */
interface Candidate {
  key: string;
  cidr: string;
  label: string | null;
  on: boolean;
}

const STEPS = ["how", "where", "networks", "address", "done"] as const;
const BACKSLASH = String.fromCharCode(92);

const nameOf = (network: { cidr: string; label: string | null }) => network.label ? `${network.label} · ${network.cidr}` : network.cidr;
const sameRange = (a: string, b: string) => rangeCovers(a, b) && rangeCovers(b, a);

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
  const [extras, setExtras] = useState<Array<{ cidr: string; label: string | null }>>([]);
  const [draftRange, setDraftRange] = useState("");
  const [draftLabel, setDraftLabel] = useState("");
  const [draftError, setDraftError] = useState("");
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
  const listedNetworks = view?.networks ?? [];
  // Trusted networks, each range once, leaving out the one that is this browser's own
  // network: it is offered above as the home network, so it can't be picked twice.
  const trusted = (view?.trusted ?? []).filter((network, index, all) =>
    !(here && sameRange(network.cidr, here.range)) &&
    all.findIndex((other) => sameRange(other.cidr, network.cidr)) === index);
  const foundId = roots && roots.length > 0 && Math.max(...roots.map((root) => root.libraryCount)) > 0
    ? [...roots].sort((a, b) => b.libraryCount - a.libraryCount)[0].id : null;
  const root = roots?.find((candidate) => candidate.id === rootId) ?? null;
  const folder = settings?.folder || "Personal";
  const sep = root?.path.includes(BACKSLASH) ? BACKSLASH : "/";
  const folderPath = root ? [root.path.replace(/[\\/]+$/, ""), ...folder.split(/[\\/]+/).filter(Boolean)].join(sep) : null;
  const limitGB = limit === "none" ? null : limit === "custom" ? Number(customLimit.replace(",", ".")) : Number(limit);
  // Every network the step offers, in the order it shows them.
  const candidates: Candidate[] = [
    ...(here ? [{ key: "home", cidr: here.range, label: t("controlAdmin:deviceSync.setup.homeLabel"), on: homeOn }] : []),
    ...trusted.map((network) => ({ key: `trusted:${network.cidr}`, cidr: network.cidr, label: network.label, on: trustedOn.includes(network.cidr) })),
    ...extras.map((network) => ({ key: `extra:${network.cidr}`, cidr: network.cidr, label: network.label, on: true }))
  ];
  /** What already lets this network's phones in — a listed network, or another ticked
   *  one that is wider (or the same and offered first) — so it can't be picked again. */
  const coveredBy = (candidate: Candidate): string | null => {
    const listedOne = listedNetworks.find((network) => rangeCovers(network.cidr, candidate.cidr));
    if (listedOne) return nameOf(listedOne);
    const order = candidates.indexOf(candidate);
    const other = candidates.find((one, index) => one !== candidate && one.on && rangeCovers(one.cidr, candidate.cidr) &&
      (!rangeCovers(candidate.cidr, one.cidr) || index < order));
    return other ? nameOf(other) : null;
  };
  /** The ranges the last step adds, each with its label: ticked, and not already covered. */
  const ranges = candidates.filter((candidate) => candidate.on && !coveredBy(candidate)).map(({ cidr, label }) => ({ cidr, label }));

  /** Adds the typed network to "Other networks", unless it is a duplicate. */
  const addExtra = () => {
    const cidr = draftRange.trim();
    if (!isRange(cidr)) { setDraftError(t("controlAdmin:deviceSync.setup.badRange")); return; }
    const same = candidates.find((candidate) => sameRange(candidate.cidr, cidr));
    if (same && !same.key.startsWith("extra:")) {
      setDraftError(t("controlAdmin:deviceSync.setup.sameAsAbove", { range: cidr, name: nameOf(same) }));
      return;
    }
    const holder = listedNetworks.find((network) => rangeCovers(network.cidr, cidr)) ??
      candidates.find((candidate) => candidate.on && rangeCovers(candidate.cidr, cidr));
    if (holder) {
      setDraftError(t("controlAdmin:deviceSync.setup.alreadyCovered", { range: cidr, name: nameOf(holder) }));
      return;
    }
    setExtras((current) => [...current, { cidr, label: draftLabel.trim() || null }]);
    setDraftRange("");
    setDraftLabel("");
    setDraftError("");
  };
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
      if (draftRange.trim()) return t("controlAdmin:deviceSync.setup.finishTyping");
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
      case "networks": {
        const home = candidates.find((candidate) => candidate.key === "home");
        const homeCover = home ? coveredBy(home) : null;
        const coveredNote = (by: string) => t("controlAdmin:deviceSync.setup.coveredBy", { name: by });
        return (
          <>
            {here ? (
              <CheckChoice
                label={t("controlAdmin:deviceSync.setup.homeNetwork", { range: here.range })}
                description={homeCover ? coveredNote(homeCover) : t("controlAdmin:deviceSync.setup.homeNetworkBody", { ip: here.ip })}
                badge={t("controlAdmin:deviceSync.setup.youAreHere")}
                checked={homeOn || homeCover != null}
                disabled={homeCover != null}
                onChange={setHomeOn}
              />
            ) : (
              <MessageBox tone="info" title={t("controlAdmin:deviceSync.setup.notHomeTitle")}>{t("controlAdmin:deviceSync.setup.notHomeBody")}</MessageBox>
            )}
            {trusted.length > 0 && (
              <div className="sync-setup-group">
                <span className="sync-setup-label">{t("controlAdmin:deviceSync.setup.trustedLabel")}</span>
                {candidates.filter((candidate) => candidate.key.startsWith("trusted:")).map((candidate) => {
                  const cover = coveredBy(candidate);
                  return (
                    <CheckChoice
                      key={candidate.key}
                      label={nameOf(candidate)}
                      description={cover ? coveredNote(cover) : undefined}
                      checked={candidate.on || cover != null}
                      disabled={cover != null}
                      onChange={(on) => setTrustedOn((current) => on ? [...current, candidate.cidr] : current.filter((cidr) => cidr !== candidate.cidr))}
                    />
                  );
                })}
              </div>
            )}
            <div className="sync-setup-group sync-setup-others">
              <span className="sync-setup-label">{t("controlAdmin:deviceSync.setup.otherNetworks")}</span>
              <span className="sync-setup-hint">{t("controlAdmin:deviceSync.setup.otherNetworksHint")}</span>
              <form
                className="sync-setup-other-add"
                onSubmit={(event) => { event.preventDefault(); addExtra(); }}
              >
                <Field label={t("controlAdmin:deviceSync.setup.rangeField")} value={draftRange} onChange={(value) => { setDraftRange(value); setDraftError(""); }} placeholder="10.10.0.0/24" required={false} />
                <Field label={t("controlAdmin:deviceSync.setup.labelField")} value={draftLabel} onChange={setDraftLabel} placeholder={t("controlAdmin:deviceSync.setup.labelPlaceholder")} required={false} />
                <Button type="submit" variant="secondary" disabled={!draftRange.trim()}>
                  <Plus size={16} aria-hidden="true" /> {t("controlAdmin:deviceSync.setup.addNetwork")}
                </Button>
              </form>
              {draftError && <MessageBox tone="warning" title={t("controlAdmin:deviceSync.setup.cantAdd")}>{draftError}</MessageBox>}
              {extras.length > 0 && (
                <ul className="sync-setup-other-list">
                  {candidates.filter((candidate) => candidate.key.startsWith("extra:")).map((candidate) => {
                    const cover = coveredBy(candidate);
                    return (
                      <li key={candidate.key}>
                        <span>
                          <strong>{candidate.label ?? candidate.cidr}</strong>
                          {candidate.label && <code>{candidate.cidr}</code>}
                          {cover && <small>{coveredNote(cover)}</small>}
                        </span>
                        <Button
                          variant="icon"
                          compact
                          aria-label={t("controlAdmin:deviceSync.setup.removeNetwork", { range: candidate.cidr })}
                          title={t("controlAdmin:deviceSync.setup.removeNetwork", { range: candidate.cidr })}
                          onClick={() => setExtras((current) => current.filter((network) => network.cidr !== candidate.cidr))}
                        >
                          <X size={16} aria-hidden="true" />
                        </Button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
            <MessageBox tone="info" title={t("controlAdmin:deviceSync.setup.separateTitle")}>{t("controlAdmin:deviceSync.setup.separateBody")}</MessageBox>
          </>
        );
      }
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
