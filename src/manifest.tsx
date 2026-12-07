import { lazy } from "react";

// Keep heavy imports out of this module: it loads on every care_fe page load, for every user.
const VitalsPanel = lazy(() => import("./components/VitalsPanel"));

/**
 * Structural mirror of the host's manifest contract. care_fe types cannot be
 * imported across the federation boundary; see care_fe/src/pluginTypes.ts.
 */
interface Manifest {
  plugin: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  routes: Record<string, (...args: any) => React.ReactNode>;
  extends: string[];
  components: {
    // The questionnaire fill page's only extension point. VitalsPanel ignores its props.
    Scribe: React.LazyExoticComponent<React.FC>;
  };
}

const manifest: Manifest = {
  plugin: "care_vitals_fe",
  routes: {},
  extends: [],
  components: {
    Scribe: VitalsPanel,
  },
};

export default manifest;
