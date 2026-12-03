// ---------------------------------------------------------------------------
// SplashScreen — desktop launch screen
// ---------------------------------------------------------------------------
// The field matches the chosen theme from the first paint: white in light
// mode, black in dark mode. The wordmark zooms in, holds, then the logo and
// the field fade out together to reveal the canvas.
// ---------------------------------------------------------------------------

import { useEffect, useRef, useState } from "react";
import logo from "../assets/BrainBank_logo5-cutout.png";
import { useSettingsStore } from "../store/settingsStore";

const ZOOM_MS = 700;
const HOLD_MS = 1500;
const FADE_MS = 420;

export function SplashScreen({ onDone }: { onDone: () => void }) {
  const theme = useSettingsStore((s) => s.theme);
  const [logoIn, setLogoIn] = useState(false);
  const [closing, setClosing] = useState(false);
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => setLogoIn(true));
    });
    const closeTimer = window.setTimeout(() => setClosing(true), ZOOM_MS + HOLD_MS);
    const doneTimer = window.setTimeout(
      () => onDoneRef.current(),
      ZOOM_MS + HOLD_MS + FADE_MS + 40
    );
    return () => {
      window.cancelAnimationFrame(frame);
      window.clearTimeout(closeTimer);
      window.clearTimeout(doneTimer);
      document.documentElement.style.background = "";
      document.body.style.background = "";
      const root = document.getElementById("root");
      if (root) root.style.background = "";
    };
  }, []);

  return (
    <div
      aria-hidden={closing}
      onTransitionEnd={(e) => {
        if (e.target === e.currentTarget && e.propertyName === "opacity" && closing) {
          onDoneRef.current();
        }
      }}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 100000,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: theme === "light" ? "#ffffff" : "#000000",
        opacity: closing ? 0 : 1,
        transition: closing ? `opacity ${FADE_MS}ms ease` : "none",
        pointerEvents: closing ? "none" : "auto",
      }}
    >
      <img
        src={logo}
        alt="BrainBank"
        draggable={false}
        style={{
          width: "min(880px, 86vw)",
          height: "auto",
          userSelect: "none",
          opacity: logoIn ? 1 : 0,
          transform: logoIn ? "scale(1)" : "scale(0.62)",
          transition: `opacity ${ZOOM_MS}ms ease-out, transform ${ZOOM_MS}ms ease-out`,
        }}
      />
    </div>
  );
}
