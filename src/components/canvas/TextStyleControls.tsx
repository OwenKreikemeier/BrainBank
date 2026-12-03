// ---------------------------------------------------------------------------
// TextStyleControls — bold, underline, and highlight for a text box or label
// ---------------------------------------------------------------------------

import { useEffect, useState } from "react";
import {
  DEFAULT_HIGHLIGHT,
  applyFormat,
  applyLink,
  findRichEditor,
  formatState,
  getHighlightColor,
  rememberSelection,
  safeHref,
  selectedLinkHref,
  setHighlightColor,
} from "../../lib/richText";

interface TextStyleControlsProps {
  widgetId: string;
  content: string;
  singleLine?: boolean;
  onChangeContent: (content: string) => void;
}

export function TextStyleControls({
  widgetId,
  content,
  singleLine = false,
  onChangeContent,
}: TextStyleControlsProps) {
  const [bold, setBold] = useState(false);
  const [underline, setUnderline] = useState(false);
  const [highlight, setHighlight] = useState(false);
  const [linked, setLinked] = useState(false);
  const [color, setColor] = useState(getHighlightColor());
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkValue, setLinkValue] = useState("");
  const [linkExisting, setLinkExisting] = useState(false);

  useEffect(() => {
    function sync() {
      const state = formatState(findRichEditor(widgetId));
      setBold(state.bold);
      setUnderline(state.underline);
      setHighlight(state.highlight);
      setLinked(state.link);
    }
    document.addEventListener("selectionchange", sync);
    return () => document.removeEventListener("selectionchange", sync);
  }, [widgetId]);

  function openLinkEditor() {
    rememberSelection(widgetId);
    const href = selectedLinkHref(findRichEditor(widgetId));
    const selected = window.getSelection()?.toString().trim() ?? "";
    setLinkExisting(!!href);
    setLinkValue(href || selected);
    setLinkOpen(true);
  }

  useEffect(() => {
    function onEditLink(event: Event) {
      const id = (event as CustomEvent<{ widgetId?: string }>).detail?.widgetId;
      if (id !== widgetId) return;
      openLinkEditor();
    }
    window.addEventListener("bb-edit-link", onEditLink);
    return () => window.removeEventListener("bb-edit-link", onEditLink);
  }, [widgetId]);

  function commitLink(next: string | null) {
    if (next != null && next.trim() === "") next = null;
    if (next != null && !safeHref(next)) return;
    const stored = applyLink(widgetId, next, content);
    if (stored != null) onChangeContent(stored);
    setLinkOpen(false);
  }

  function run(
    kind: "bold" | "underline" | "highlight",
    nextColor = color,
    forceColor = false
  ) {
    const stored = applyFormat(widgetId, kind, {
      singleLine,
      content,
      color: nextColor,
      forceColor,
    });
    if (stored != null) onChangeContent(stored);
  }

  return (
    <div style={{ display: "flex", alignItems: "center", gap: 2 }}>
      <FormatButton
        label="Bold"
        title="Bold (Ctrl+B)"
        pressed={bold}
        onMouseDown={() => rememberSelection(widgetId)}
        onClick={() => run("bold")}
      >
        <span style={{ fontWeight: 800 }}>B</span>
      </FormatButton>
      <FormatButton
        label="Underline"
        title="Underline (Ctrl+U)"
        pressed={underline}
        onMouseDown={() => rememberSelection(widgetId)}
        onClick={() => run("underline")}
      >
        <span style={{ textDecoration: "underline" }}>U</span>
      </FormatButton>
      <FormatButton
        label="Highlight"
        title="Highlight (Ctrl+Alt+H)"
        pressed={highlight}
        onMouseDown={() => rememberSelection(widgetId)}
        onClick={() => run("highlight")}
      >
        <span
          style={{
            background: color,
            color: "#1a1a1a",
            borderRadius: 2,
            padding: "0 3px",
            fontWeight: 700,
            lineHeight: 1.2,
          }}
        >
          H
        </span>
      </FormatButton>
      <FormatButton
        label="Link"
        title="Link (Ctrl+K)"
        pressed={linked || linkOpen}
        onMouseDown={() => rememberSelection(widgetId)}
        onClick={openLinkEditor}
      >
        <LinkGlyph />
      </FormatButton>
      {linkOpen && (
        <form
          data-hud
          onSubmit={(e) => {
            e.preventDefault();
            commitLink(linkValue);
          }}
          style={{ display: "flex", alignItems: "center", gap: 4 }}
        >
          <input
            autoFocus
            aria-label="Link address"
            placeholder="https://"
            value={linkValue}
            onChange={(e) => setLinkValue(e.target.value)}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === "Escape") {
                e.preventDefault();
                setLinkOpen(false);
              }
            }}
            style={{
              width: 180,
              height: 26,
              borderRadius: 6,
              border: "1px solid rgba(255,255,255,0.2)",
              background: "rgba(255,255,255,0.08)",
              color: "inherit",
              padding: "0 8px",
              fontSize: 13,
            }}
          />
          <button type="submit" style={linkActionStyle}>
            Apply
          </button>
          {linkExisting && (
            <button
              type="button"
              style={linkActionStyle}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => commitLink(null)}
            >
              Remove
            </button>
          )}
        </form>
      )}
      <input
        type="color"
        aria-label="Highlight color"
        title="Highlight color"
        value={color}
        onPointerDown={() => rememberSelection(widgetId)}
        onChange={(e) => {
          const next = e.target.value || DEFAULT_HIGHLIGHT;
          setColor(next);
          setHighlightColor(next);
          run("highlight", next, true);
        }}
        style={{
          width: 28,
          height: 26,
          border: "none",
          background: "none",
          cursor: "pointer",
          padding: 0,
        }}
      />
    </div>
  );
}

function LinkGlyph() {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true">
      <path
        d="M6.4 9.6 9.6 6.4"
        stroke="currentColor"
        strokeWidth="1.6"
        fill="none"
        strokeLinecap="round"
      />
      <path
        d="M7.1 5.1 8 4.2a2.5 2.5 0 0 1 3.5 3.5l-.9.9"
        stroke="currentColor"
        strokeWidth="1.6"
        fill="none"
        strokeLinecap="round"
      />
      <path
        d="M8.9 10.9 8 11.8a2.5 2.5 0 0 1-3.5-3.5l.9-.9"
        stroke="currentColor"
        strokeWidth="1.6"
        fill="none"
        strokeLinecap="round"
      />
    </svg>
  );
}

const linkActionStyle: React.CSSProperties = {
  height: 26,
  padding: "0 8px",
  borderRadius: 6,
  border: "1px solid rgba(255,255,255,0.15)",
  background: "rgba(255,255,255,0.08)",
  color: "inherit",
  fontSize: 12,
  cursor: "pointer",
};

function FormatButton({
  label,
  title,
  pressed,
  onMouseDown,
  onClick,
  children,
}: {
  label: string;
  title: string;
  pressed: boolean;
  onMouseDown: () => void;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      title={title}
      aria-label={label}
      aria-pressed={pressed}
      onMouseDown={(e) => {
        e.preventDefault();
        onMouseDown();
      }}
      onClick={onClick}
      style={{
        width: 28,
        height: 28,
        padding: 0,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        cursor: "pointer",
        background: pressed ? "rgba(80,160,255,0.4)" : "rgba(255,255,255,0.08)",
        color: "inherit",
        border: "1px solid rgba(255,255,255,0.15)",
        borderRadius: 6,
        fontSize: 13,
      }}
    >
      {children}
    </button>
  );
}
