import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";

import pluginCss from "@/style/index.css?inline";

import { useEncounterRoute } from "@/hooks/useEncounterRoute";
import { useFloatingPanel } from "@/hooks/useFloatingPanel";
import { type VitalsData, type VitalsError, useExtras, useVitals } from "@/hooks/useVitals";
import { cn } from "@/lib/cn";
import { type Flag, flagFor } from "@/lib/thresholds";
import {
  type CurrentVitals,
  type Reading,
  type UserRef,
  VITALS,
  ageInMonths,
  ageLabel,
  isValidDate,
  newestReading,
} from "@/lib/vitals";

const STYLE_ID = "care-vitals-style";
const ADULT_MONTHS = 216;
const HOUR = 60 * 60 * 1000;

/** The plugin's Tailwind build is not injected by the host, so add it while the panel is shown. */
function usePluginStyles() {
  useEffect(() => {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = pluginCss;
    document.head.appendChild(style);
    return () => style.remove();
  }, []);
}

const isToday = (iso: string) => new Date(iso).toDateString() === new Date().toDateString();
const timeText = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
const dateText = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "2-digit", month: "short" });
const personName = (u?: UserRef) => [u?.first_name, u?.last_name].filter(Boolean).join(" ");

/**
 * Read-only floating panel with the encounter's vitals and allergies, shown on
 * the questionnaire fill page.
 *
 * Mounted through the `Scribe` extension point (the only plugin slot on that
 * page); the slot's props are not used. The panel is portalled to
 * document.body so it stays fixed on screen regardless of the page layout.
 */
export default function VitalsPanel() {
  usePluginStyles();
  const route = useEncounterRoute();
  if (!route) return null;
  return createPortal(
    <div className="care-vitals-container" style={{ display: "contents" }}>
      <Panel patientId={route.patientId} encounterId={route.encounterId} />
    </div>,
    document.body,
  );
}

function Panel({ patientId, encounterId }: { patientId: string; encounterId: string }) {
  const { t } = useTranslation();
  const { data, error, loading, refresh } = useVitals(patientId, encounterId);
  const { panelRef, minimised, setMinimised, position, onHeaderPointerDown, onHeaderClick, dock } = useFloatingPanel();

  return (
    <div
      ref={panelRef}
      role="complementary"
      aria-label={t("vitals__title")}
      // z-40 keeps CARE pop-ups (z-50) on top of the panel.
      className="fixed z-40 w-[270px] overflow-y-auto rounded-xl bg-white text-xs text-[#1F2E2B] shadow-[0_14px_30px_rgba(14,59,51,.22),0_0_0_1px_rgba(14,59,51,.14)]"
      style={
        position
          ? { left: position.x, top: position.y, maxHeight: Math.max(200, window.innerHeight - position.y - 10) }
          : { right: 20, top: 110, maxHeight: "calc(100vh - 130px)" }
      }
    >
      <div
        className="flex cursor-pointer select-none items-center justify-between bg-[#0E3B33] py-2 pr-2.5 pl-3 text-[#F6F7F2]"
        title={t("vitals__drag_hint")}
        onPointerDown={onHeaderPointerDown}
        onClick={onHeaderClick}
        onDoubleClick={dock}
      >
        <b className="text-[13px] tracking-[.06em] uppercase">{t("vitals__title")}</b>
        <span className="flex gap-1">
          <HeaderButton label={t("vitals__refresh")} onClick={refresh}>
            <span className={cn(loading && "inline-block animate-spin")}>↻</span>
          </HeaderButton>
          <HeaderButton label={minimised ? t("vitals__open") : t("vitals__minimise")} onClick={() => setMinimised(!minimised)}>
            {minimised ? "▢" : "—"}
          </HeaderButton>
        </span>
      </div>
      {!minimised && <PanelBody data={data} error={error} />}
    </div>
  );
}

function HeaderButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={onClick}
      className="rounded px-1.5 py-0.5 text-[13px] text-[#9DBDB3] hover:bg-white/10 hover:text-white"
    >
      {children}
    </button>
  );
}

function Message({ children, error }: { children: React.ReactNode; error?: boolean }) {
  return <div className={cn("px-3 py-3 leading-snug text-[#6B7A76]", error && "font-semibold text-[#B03A2E]")}>{children}</div>;
}

function PanelBody({ data, error }: { data: VitalsData | null; error: VitalsError | null }) {
  const { t } = useTranslation();
  if (error && !data) return <Message error>{t(`vitals__error_${error}`)}</Message>;
  if (!data) return <Message>{t("vitals__loading")}</Message>;

  const { patient, current, currentIds, updatedAt } = data;
  const ageMonths = ageInMonths(patient);
  const sex = patient?.gender === "male" ? t("vitals__male_short") : patient?.gender === "female" ? t("vitals__female_short") : "";
  const newest = newestReading(current);

  return (
    <>
      {patient?.name ? (
        <div className="flex items-baseline justify-between gap-2 px-3 pt-1.5 text-[11.5px] font-bold break-words text-[#0E3B33]">
          <span>{patient.name}</span>
          <span className="shrink-0 font-medium text-[#6B7A76]">{[ageLabel(ageMonths), sex].filter(Boolean).join(" · ")}</span>
        </div>
      ) : (
        <Message error>{t("vitals__patient_unconfirmed")}</Message>
      )}
      {ageMonths != null && ageMonths < ADULT_MONTHS && (
        <div className="mx-3 mt-1.5 rounded-md bg-[#EEF4FB] px-2 py-1 text-[11px] text-[#2C4A6B]">
          {ageMonths < 60 ? t("vitals__child_note_imnci") : t("vitals__child_note")}
        </div>
      )}
      {newest ? (
        <>
          <RecordedLine reading={newest} />
          <VitalRows current={current} ageMonths={ageMonths} newestAt={new Date(newest.at!).getTime()} />
        </>
      ) : (
        <Message>{t("vitals__no_vitals")}</Message>
      )}
      <Extras patientId={data.patientId} currentIds={currentIds} />
      <div className="border-t border-[#EEF2EF] px-3 py-1.5 text-[10.5px] text-[#8A9893]">
        {t("vitals__updated", { time: updatedAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) })}
      </div>
    </>
  );
}

function RecordedLine({ reading }: { reading: Reading }) {
  const { t } = useTranslation();
  if (!isValidDate(reading.at)) return null;
  const when = `${isToday(reading.at) ? t("vitals__today") : dateText(reading.at)} ${timeText(reading.at)}`;
  const text = [when, personName(reading.by)].filter(Boolean).join(" · ");
  return <div className="px-3 pt-0.5 pb-1 text-[11px] text-[#6B7A76]">{text}</div>;
}

function VitalRows({ current, ageMonths, newestAt }: { current: CurrentVitals; ageMonths: number | null; newestAt: number }) {
  const { t } = useTranslation();
  return (
    <div className="px-3 pb-1.5">
      {VITALS.filter((v) => v.key !== "height").map((v) => {
        const reading = current[v.key];
        let value = "—";
        let unit = "";
        if (reading?.kind === "bp") {
          const ok = reading.sys != null && reading.dia != null;
          value = ok ? `${reading.sys}/${reading.dia}` : t("vitals__invalid");
          unit = ok ? "mmHg" : "";
        } else if (reading) {
          value = reading.value == null ? t("vitals__invalid") : String(reading.value);
          unit = reading.value == null ? "" : reading.unit;
        }
        // In IPD vitals are taken at different times: show the time of a value over an hour older than the newest.
        const stale = reading?.at && isValidDate(reading.at) && newestAt - new Date(reading.at).getTime() > HOUR ? reading.at : undefined;
        return <VitalRow key={v.key} label={v.label} value={value} unit={unit} flag={flagFor(v.key, reading, ageMonths)} staleAt={stale} />;
      })}
    </div>
  );
}

function VitalRow({ label, value, unit, flag, staleAt }: { label: string; value: string; unit: string; flag: Flag; staleAt?: string }) {
  const { t } = useTranslation();
  const abnormal = flag !== "";
  return (
    <div
      className={cn(
        "flex items-baseline justify-between border-b border-[#F0F3F1] py-[5px]",
        abnormal && "-mx-3 bg-[#FDECEA] px-3 py-1.5",
      )}
    >
      <span className={cn("text-[#6B7A76]", abnormal && "font-bold text-[#B03A2E]")}>
        {label}
        {flag === "hi" && ` ▲ ${t("vitals__high")}`}
        {flag === "lo" && ` ▼ ${t("vitals__low")}`}
        {staleAt && (
          <span className="block text-[10px] font-normal text-[#8A9893]">
            {isToday(staleAt) ? t("vitals__today").toLowerCase() : dateText(staleAt)} {timeText(staleAt)}
          </span>
        )}
      </span>
      <span className={cn("max-w-[62%] text-right text-[15px] font-bold break-words", abnormal && "text-[#B03A2E]")}>
        {value}
        {unit && <span className="ml-0.5 text-[10.5px] font-medium text-[#6B7A76]">{unit}</span>}
      </span>
    </div>
  );
}

const EXTRAS_KEY = "care-vitals:show-extras";

/** Allergies and previous visit: two extra calls, made only when this section is open. */
function Extras({ patientId, currentIds }: { patientId: string; currentIds: Set<string> }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(() => {
    try {
      return localStorage.getItem(EXTRAS_KEY) === "1";
    } catch {
      return false;
    }
  });
  const toggle = () => {
    setOpen(!open);
    try {
      localStorage.setItem(EXTRAS_KEY, open ? "0" : "1");
    } catch {
      /* storage unavailable */
    }
  };
  const { extras, error } = useExtras(patientId, currentIds, open);
  return (
    <div className="mt-1">
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        className="flex w-full items-center justify-between px-3 py-1.5 text-left text-[11px] font-semibold text-[#0E3B33] hover:bg-[#F3F6F4]"
      >
        {t("vitals__extras")}
        <span aria-hidden>{open ? "▴" : "▾"}</span>
      </button>
      {open &&
        (error ? (
          <Message error>{t(`vitals__error_${error}`)}</Message>
        ) : !extras ? (
          <Message>{t("vitals__loading")}</Message>
        ) : (
          <>
            <AllergyBox names={extras.allergies.map((a) => a.code?.display || t("vitals__allergy_unknown"))} />
            {extras.previous && <PreviousVisit date={extras.previous.date} vitals={extras.previous.vitals} />}
          </>
        ))}
    </div>
  );
}

function AllergyBox({ names }: { names: string[] }) {
  const { t } = useTranslation();
  if (!names.length)
    return (
      <div className="mx-3 mt-1 mb-2.5 rounded-lg border border-[#E1E8E4] bg-[#F3F6F4] px-2.5 py-[7px] text-[#4A5A56]">
        {t("vitals__allergy_none")}
      </div>
    );
  return (
    <div className="mx-3 mt-1 mb-2.5 rounded-lg border border-[#F3D2A8] bg-[#FFF4E5] px-2.5 py-[7px] font-semibold text-[#8A3B0E]">
      ⚠ {t("vitals__allergy")}: {names.join(", ")}
    </div>
  );
}

function PreviousVisit({ date, vitals }: { date: string; vitals: CurrentVitals }) {
  const { t } = useTranslation();
  const bits: string[] = [];
  const { bp, weight, rbs } = vitals;
  if (bp?.sys != null && bp.dia != null) bits.push(`BP ${bp.sys}/${bp.dia}`);
  if (weight?.value != null) bits.push(`Wt ${weight.value}${weight.unit ? ` ${weight.unit}` : ""}`);
  if (rbs?.value != null) bits.push(`RBS ${rbs.value}${rbs.unit ? ` ${rbs.unit}` : ""}`);
  if (!bits.length) return null;
  return (
    <div className="mx-3 mb-2.5 border-t border-[#EEF2EF] pt-[7px] text-[11.5px] leading-normal text-[#3D4A47]">
      <div className="text-[10px] font-bold tracking-[.06em] text-[#6B7A76] uppercase">
        {t("vitals__previous_visit")}
        {isValidDate(date) && ` · ${dateText(date)}`}
      </div>
      {bits.join(" · ")}
    </div>
  );
}
