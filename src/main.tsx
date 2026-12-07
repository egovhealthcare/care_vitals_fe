import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

/**
 * Standalone harness, NOT the federation entrypoint. The host only imports
 * `./manifest`. This page exists so `vite preview` serves something.
 */
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <p style={{ fontFamily: "sans-serif", padding: 24 }}>
      care_vitals_fe: open an encounter form in CARE with this plugin enabled to
      see the vitals panel.
    </p>
  </StrictMode>,
);
