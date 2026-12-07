import { useEffect } from "react";

import panelCss from "@/style/vitals-panel.css?raw";

import { startVitalsPanel } from "@/lib/vitalsPanel.js";

const STYLE_ID = "care-vitals-panel-style";
let mounted = 0;

/**
 * Mounted through the `Scribe` extension point, which care_fe renders on the
 * questionnaire fill page. That is the only plugin slot on the form page today,
 * so this component ignores the slot's props and renders nothing in place.
 * It shows a floating, read-only vitals panel (fixed position, attached to
 * document.body) for the encounter in the URL, and removes it on unmount.
 */
export default function VitalsPanel() {
  useEffect(() => {
    // One panel per page, even if the slot renders more than once (or twice in StrictMode).
    if (mounted++ > 0) {
      return () => {
        mounted--;
      };
    }
    let style = document.getElementById(STYLE_ID);
    if (!style) {
      style = document.createElement("style");
      style.id = STYLE_ID;
      style.textContent = panelCss;
      document.head.appendChild(style);
    }
    const stop = startVitalsPanel({
      apiBase: window.CARE_API_URL,
      refreshSeconds: 60,
      showPreviousVisit: true,
    });
    return () => {
      mounted--;
      stop();
      document.getElementById(STYLE_ID)?.remove();
    };
  }, []);

  return null;
}
