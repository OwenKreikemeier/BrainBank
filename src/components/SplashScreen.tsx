// ---------------------------------------------------------------------------
// SplashScreen — desktop launch screen
// ---------------------------------------------------------------------------
// The field matches the chosen theme from the first paint: white in light
// mode, the app's own dark canvas colour in dark mode. The wordmark fades in
// while rising a little, rests for a second, then rushes at the viewer and
// past the screen. Only after that does the field dissolve to show the canvas.
// ---------------------------------------------------------------------------

import { useEffect, useRef, useState } from "react";
import logo from "../assets/BrainBank_logo5-cutout.png";
import { THEME_COLORS, useSettingsStore } from "../store/settingsStore";

const RISE_MS = 700;
const HOLD_MS = 1000;
const FLY_MS = 650;
// The flight accelerates, so the logo has left the window well before the
// growth finishes. The field starts to dissolve at that point, not after a
// pause on an empty screen.
const FLY_PAST_MS = 460;
const DISSOLVE_MS = 450;
const RISE_PX = 22;
// Large enough that the gap the viewer flies through outgrows the window.
const FLY_SCALE = 260;
// The gap between "Brain" and "Bank", so the flight passes between the two
// words instead of into a letter.
const FLY_ORIGIN = "50.8% 50%";

type Phase = "waiting" | "in" | "fly" | "dissolve";

export function SplashScreen({ onDone }: { onDone: () => void }) {
  const theme = useSettingsStore((s) => s.theme);
  const [phase, setPhase] = useState<Phase>("waiting");
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  useEffect(() => {
    const timers: number[] = [];
    let secondFrame = 0;
    // The clock starts on the first painted frame, so a window that is slow to
    // appear never eats into the animation.
    const firstFrame = window.requestAnimationFrame(() => {
      secondFrame = window.requestAnimationFrame(() => {
        setPhase("in");
        const flyAt = RISE_MS + HOLD_MS;
        const dissolveAt = flyAt + FLY_PAST_MS;
        timers.push(window.setTimeout(() => setPhase("fly"), flyAt));
        timers.push(window.setTimeout(() => setPhase("dissolve"), dissolveAt));
        timers.push(
          window.setTimeout(() => onDoneRef.current(), dissolveAt + DISSOLVE_MS + 40)
        );
      });
    });
    return () => {
      window.cancelAnimationFrame(firstFrame);
      window.cancelAnimationFrame(secondFrame);
      timers.forEach((timer) => window.clearTimeout(timer));
      document.documentElement.style.background = "";
      document.body.style.background = "";
      const root = document.getElementById("root");
      if (root) root.style.background = "";
    };
  }, []);

  const closing = phase === "dissolve";
  const flown = phase === "fly" || closing;

  return (
    <div
      aria-hidden={closing}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 100000,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        overflow: "hidden",
        background: theme === "light" ? "#ffffff" : THEME_COLORS.dark.background,
        opacity: closing ? 0 : 1,
        transition: closing ? `opacity ${DISSOLVE_MS}ms ease` : "none",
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
          willChange: "transform, opacity",
          transformOrigin: FLY_ORIGIN,
          opacity: phase === "waiting" ? 0 : 1,
          transform: flown
            ? `translateY(0px) scale(${FLY_SCALE})`
            : phase === "in"
              ? "translateY(0px) scale(1)"
              : `translateY(${RISE_PX}px) scale(1)`,
          transition: flown
            ? `transform ${FLY_MS}ms cubic-bezier(0.5, 0, 0.75, 0)`
            : `opacity ${RISE_MS}ms ease, transform ${RISE_MS}ms ease`,
        }}
      />
    </div>
  );
}
