import { useEffect, useMemo, useState } from "react";

const ROUTE = /\/facility\/([^/]+)\/patient\/([^/]+)\/encounter\/([^/]+)\/questionnaire/;

export interface EncounterRoute {
  facilityId: string;
  patientId: string;
  encounterId: string;
}

function parse(pathname: string): EncounterRoute | null {
  const m = pathname.match(ROUTE);
  return m ? { facilityId: m[1], patientId: m[2], encounterId: m[3] } : null;
}

/**
 * The encounter in the current URL. The host's router is not shared with
 * plugins, so the path is read from window.location and re-checked on
 * navigation (popstate) and once a second for in-app pushState navigation.
 */
export function useEncounterRoute(): EncounterRoute | null {
  const [path, setPath] = useState(() => window.location.pathname);
  useEffect(() => {
    const check = () => setPath(window.location.pathname);
    window.addEventListener("popstate", check);
    const timer = setInterval(check, 1000);
    return () => {
      window.removeEventListener("popstate", check);
      clearInterval(timer);
    };
  }, []);
  const route = parse(path);
  const { facilityId, patientId, encounterId } = route ?? {};
  // Keep a stable object while the ids are unchanged, so effects keyed on it do not re-run.
  return useMemo(
    () => (facilityId && patientId && encounterId ? { facilityId, patientId, encounterId } : null),
    [facilityId, patientId, encounterId],
  );
}
