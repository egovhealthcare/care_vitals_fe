import { useEffect } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";

import pluginCss from "@/style/index.css?inline";

import { useEncounterRoute } from "@/hooks/useEncounterRoute";
import { useFloatingPanel } from "@/hooks/useFloatingPanel";
import { usePluginStrings } from "@/hooks/usePluginStrings";
import { type VitalsData, type VitalsError, useVitals } from "@/hooks/useVitals";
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
 * Read-only floating panel with the encounter's latest vitals, shown on
 * the questionnaire fill page.
 *
 * Mounted through the `Scribe` extension point (the only plugin slot on that
 * page); the slot's props are not used. The panel is portalled to
 * document.body so it stays fixed on screen regardless of the page layout.
 */
export default function VitalsPanel() {
  usePluginStrings();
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
  const { data, error } = useVitals(patientId, encounterId);
  const { panelRef, minimised, setMinimised, position, onHeaderPointerDown, onHeaderClick, dock } = useFloatingPanel();

  return (
    <div
      ref={panelRef}
      role="complementary"
      aria-label={t("vitals__title")}
      // z-40 keeps CARE pop-ups (z-50) on top of the panel.
      className={cn(
        "fixed z-40 overflow-y-auto bg-white text-xs text-[#1F2E2B] shadow-[0_14px_30px_rgba(14,59,51,.22),0_0_0_1px_rgba(14,59,51,.14)]",
        // Closed: a small pill. Open: the full card.
        minimised ? "w-auto rounded-full" : "w-[270px] max-w-[calc(100vw-16px)] rounded-xl",
        // Docked bottom-right: above the Voice Autofill button, clear of the Cancel / Save bar at the top.
        // On short screens (phone in landscape) that spot is on the Save button: dock mid-right instead.
        !position &&
          "right-4 bottom-[88px] max-h-[calc(100vh-300px)] [@media(max-height:500px)]:top-1/2 [@media(max-height:500px)]:bottom-auto [@media(max-height:500px)]:max-h-[calc(100vh-16px)] [@media(max-height:500px)]:-translate-y-1/2",
      )}
      style={position ? { left: position.x, top: position.y, maxHeight: "calc(100vh - 16px)" } : undefined}
    >
      <div
        className={cn(
          "flex cursor-grab select-none items-center justify-between bg-[#0E3B33] text-[#F6F7F2] active:cursor-grabbing",
          minimised ? "gap-1.5 py-1.5 pr-1.5 pl-3" : "py-2 pr-2.5 pl-3",
        )}
        // The page must not scroll while the header is dragged with a finger.
        style={{ touchAction: "none" }}
        title={t("vitals__drag_hint")}
        onPointerDown={onHeaderPointerDown}
        onClick={onHeaderClick}
        onDoubleClick={dock}
        // Finger taps on the header are handled on pointerup. Cancel the click the browser
        // would send next: touch adjustment can deliver it to a button under or near the panel.
        onTouchEnd={(e) => {
          if (!(e.target as HTMLElement).closest("button")) e.preventDefault();
        }}
      >
        <b className={cn("tracking-[.06em] uppercase", minimised ? "text-[11px]" : "text-[13px]")}>
          {minimised ? t("vitals__pill") : t("vitals__title")}
        </b>
        <span className="flex gap-1">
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

  const { patient, current, loadedAt } = data;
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
      <div className="border-t border-[#EEF2EF] px-3 py-1.5 text-[10.5px] text-[#8A9893]">
        {t("vitals__loaded", { time: loadedAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) })}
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
      {/* Only vitals that have a reading: a vital never recorded gets no row. */}
      {VITALS.filter((v) => v.key !== "height" && current[v.key]).map((v) => {
        const reading = current[v.key];
        let value = "";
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
        "flex items-center justify-between gap-2 border-b border-[#F0F3F1] py-[5px]",
        abnormal && "-mx-3 border-l-[3px] border-l-[#C0392B] bg-[#FDF0EE] pr-3 pl-[9px]",
      )}
    >
      <span className={cn("text-[12px] text-[#6B7A76]", abnormal && "font-medium text-[#3D2522]")}>
        {label}
        {abnormal && (
          <span className="ml-1.5 inline-block rounded bg-[#C0392B] px-1.5 py-px align-[1px] text-[9.5px] font-semibold tracking-[.04em] text-white uppercase">
            {flag === "hi" ? `↑ ${t("vitals__high")}` : `↓ ${t("vitals__low")}`}
          </span>
        )}
        {staleAt && (
          <span className="block text-[10px] font-normal text-[#8A9893]">
            {isToday(staleAt) ? t("vitals__today").toLowerCase() : dateText(staleAt)} {timeText(staleAt)}
          </span>
        )}
      </span>
      <span className={cn("max-w-[62%] text-right text-[15px] font-semibold break-words tabular-nums", abnormal && "text-[#B03A2E]")}>
        {value}
        {unit && <span className="ml-0.5 text-[10.5px] font-normal text-[#6B7A76]">{unit}</span>}
      </span>
    </div>
  );
}
