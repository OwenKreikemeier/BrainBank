// ---------------------------------------------------------------------------
// NoteView — a single sticky note
// ---------------------------------------------------------------------------
// Positioned in absolute screen pixels by NotesLayer. The body is pass-through
// (pointerEvents: none) so the canvas underneath still pans/zooms and accepts
// child placement. The TITLE BAR is interactive (only for direct children of
// the current frame that are large enough): hover darkens it, double-click
// renames the title in place, press+drag moves the note, right-click opens
// the context menu.
// Corner handles allow resizing (opposite corner stays fixed, always square).
// ---------------------------------------------------------------------------

import { useEffect, useRef, useState } from "react";
import {
  BASE_CELL_PX,
  DEFAULT_TITLE_COLOR,
  DEFAULT_TITLE_FONT,
  DEFAULT_TITLE_FONT_SIZE,
  INTERIOR_SPAN,
  MIN_INTERACT_PX,
  MIN_RENDER_PX,
  NOTE_INVALID_STROKE,
  SELECTION_STROKE,
  TITLE_BAR_CELLS,
  TITLE_HOVER_OVERLAY,
  type Note,
  type ScreenRect,
} from "../../types";
import { useCanvasStore } from "../../store/canvasStore";
import { useNotesStore } from "../../store/notesStore";
import { useWidgetsStore } from "../../store/widgetsStore";
import { useUiStore } from "../../store/uiStore";
import { useSettingsStore } from "../../store/settingsStore";
import { useNoteDrag } from "../../hooks/useNoteDrag";
import { useNoteResize, type Corner } from "../../hooks/useNoteResize";
import { fitSingleLineFont } from "../../lib/fitTextFont";
import { WidgetView } from "./WidgetView";

interface NoteViewProps {
  note: Note;
  rect: ScreenRect;
  interactive: boolean;
}

/** True if this note is the one being dragged/resized, or nested inside it. */
function isInLiftedSubtree(note: Note, liftedId: string | null): boolean {
  if (!liftedId) return false;
  let current: Note | undefined = note;
  while (current) {
    if (current.id === liftedId) return true;
    current = current.parentId
      ? useNotesStore.getState().getNote(current.parentId)
      : undefined;
  }
  return false;
}

/** Corner depth label as a fraction of the note's on-screen width. */
const DEPTH_SIZE_RATIO = 0.035;
const DEPTH_PAD_RATIO = 0.016;

export function NoteView({ note, rect, interactive }: NoteViewProps) {
  const [hovered, setHovered] = useState(false);
  const editingNoteId = useUiStore((s) => s.editingNoteId);
  const openContextMenu = useUiStore((s) => s.openContextMenu);
  const { invalid: dragInvalid, dragHandlers } = useNoteDrag(note);
  const { invalid: resizeInvalid, handlersFor } = useNoteResize(note);
  const showNoteIds = useSettingsStore((s) => s.showNoteIds);
  const liftedNoteIds = useUiStore((s) => s.liftedNoteIds);
  const selected = useUiStore((s) => s.selectedNoteIds.includes(note.id));
  const selectionInvalid = useUiStore((s) => s.selectionInvalid);
  const multi = useUiStore(
    (s) => s.selectedNoteIds.length + s.selectedWidgetIds.length > 1
  );

  const titleBarHeight = rect.h * (TITLE_BAR_CELLS / INTERIOR_SPAN);
  const isInteractive = interactive && rect.w >= MIN_INTERACT_PX;
  const isEditing = editingNoteId === note.id;
  const titlePadX = Math.min(8, Math.max(0, rect.w * 0.04));
  const titleColor = note.titleColor ?? DEFAULT_TITLE_COLOR;
  const titleFontFamily = note.titleFontFamily ?? DEFAULT_TITLE_FONT;
  const titleFontSize = note.titleFontSize ?? DEFAULT_TITLE_FONT_SIZE;
  const cellPx = note.size > 0 ? rect.w / note.size : BASE_CELL_PX;
  const titleTargetPx = Math.min(
    Math.max(1, titleFontSize * (cellPx / BASE_CELL_PX)),
    titleBarHeight * 0.85
  );
  const titleLabel = note.title || (isInteractive ? "Untitled" : "");
  const titleFit = titleLabel
    ? fitSingleLineFont({
        content: titleLabel,
        targetPx: titleTargetPx,
        widthPx: Math.max(0, rect.w - titlePadX * 2),
        fontFamily: titleFontFamily,
      })
    : { px: titleTargetPx, visible: false };
  const depthLabel = `Depth ${note.depth}`;
  const depthTargetPx = Math.min(
    Math.max(1, rect.w * DEPTH_SIZE_RATIO),
    titleBarHeight * 0.55
  );
  const depthPad = Math.max(0.5, rect.w * DEPTH_PAD_RATIO);
  const depthFit = fitSingleLineFont({
    content: depthLabel,
    targetPx: depthTargetPx,
    widthPx: Math.max(0, rect.w - depthPad * 2),
    fontFamily: "monospace",
  });
  const editorFontSize = Math.max(9, titleTargetPx);
  const widgetsVersion = useWidgetsStore((s) => s.version);
  void widgetsVersion;
  const hostedWidgets = useWidgetsStore.getState().getForNote(note.id);
  const innerCellPx = rect.w / INTERIOR_SPAN;
  const moving = liftedNoteIds.includes(note.id);
  const lifted = liftedNoteIds.some((id) => isInLiftedSubtree(note, id));
  const invalid =
    dragInvalid || resizeInvalid || (selectionInvalid && moving);

  return (
    <div
      style={{
        position: "absolute",
        left: rect.x,
        top: rect.y,
        width: rect.w,
        height: rect.h,
        background: note.color,
        boxShadow: "0 2px 8px rgba(0,0,0,0.35)",
        outline: invalid
          ? `2px solid ${NOTE_INVALID_STROKE}`
          : selected
            ? `2px solid ${SELECTION_STROKE}`
            : "none",
        outlineOffset: -1,
        pointerEvents: "none",
        overflow: "visible",
        zIndex: lifted ? 3 : 0,
      }}
    >
      {/* depth label — toggleable in settings; size follows the note's screen size */}
      {showNoteIds && (
        <div
          style={{
            position: "absolute",
            top: depthPad * 0.6,
            left: depthPad,
            fontFamily: "monospace",
            fontSize: depthFit.px,
            lineHeight: 1,
            color: "rgba(0,0,0,0.55)",
            whiteSpace: "nowrap",
            pointerEvents: "none",
            visibility: depthFit.visible ? "visible" : "hidden",
          }}
        >
          {depthLabel}
        </div>
      )}

      {/* Title bar */}
      <div
        data-note-interactive={isInteractive ? "" : undefined}
        data-selected={isInteractive && selected ? "true" : undefined}
        onPointerEnter={() => isInteractive && setHovered(true)}
        onPointerLeave={() => setHovered(false)}
        onDoubleClick={(e) => {
          if (!isInteractive || isEditing) return;
          e.stopPropagation();
          e.preventDefault();
          const ui = useUiStore.getState();
          ui.selectNote(note.id, false);
          ui.setEditingNote(note.id);
        }}
        onContextMenu={(e) => {
          if (!isInteractive) return;
          e.preventDefault();
          e.stopPropagation();
          openContextMenu({ noteId: note.id, x: e.clientX, y: e.clientY });
        }}
        {...(isInteractive && !isEditing ? dragHandlers : {})}
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          width: "100%",
          height: titleBarHeight,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background:
            isInteractive && hovered ? TITLE_HOVER_OVERLAY : "transparent",
          cursor: isInteractive
            ? isEditing
              ? "text"
              : selected
                ? "grab"
                : "pointer"
            : "default",
          pointerEvents: isInteractive ? "auto" : "none",
          padding: `0 ${titlePadX}px`,
          boxSizing: "border-box",
          zIndex: 10000,
        }}
      >
        {isEditing ? (
          <TitleEditor
            note={note}
            fontSize={editorFontSize}
            fontFamily={titleFontFamily}
            color={titleColor}
          />
        ) : (
          <span
            style={{
              fontSize: titleFit.px,
              fontFamily: titleFontFamily,
              fontWeight: 600,
              color: titleColor,
              whiteSpace: "nowrap",
              visibility: titleFit.visible ? "visible" : "hidden",
              pointerEvents: "none",
            }}
          >
            {titleLabel}
          </span>
        )}
      </div>

      {isInteractive && selected && !isEditing && (
        <div
          data-note-interactive=""
          data-selected="true"
          {...dragHandlers}
          onDoubleClick={(e) => {
            e.stopPropagation();
            e.preventDefault();
            useCanvasStore.getState().enterNote(note.id, e.clientX, e.clientY);
          }}
          style={{
            position: "absolute",
            top: titleBarHeight,
            left: 0,
            right: 0,
            bottom: 0,
            cursor: "grab",
            zIndex: 1,
          }}
        />
      )}

      {hostedWidgets.map((widget) => {
        const w = widget.width * innerCellPx;
        const h = widget.height * innerCellPx;
        if (w < MIN_RENDER_PX || h < MIN_RENDER_PX) return null;
        return (
          <WidgetView
            key={widget.id}
            widget={widget}
            rect={{
              x: widget.x * innerCellPx,
              y: widget.y * innerCellPx,
              w,
              h,
            }}
            cellPx={innerCellPx}
            interactive={false}
          />
        );
      })}

      {/* Corner resize handles — stay mounted while this note is being
          resized so shrinking below MIN_INTERACT_PX cannot drop capture. */}
      {(isInteractive || moving) &&
        selected &&
        !isEditing &&
        !multi &&
        CORNERS.map((corner) => (
          <div
            key={corner}
            data-note-interactive=""
            data-object-handle=""
            {...handlersFor(corner)}
            style={cornerHandleStyle(corner)}
          />
        ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Corner handles
// ---------------------------------------------------------------------------

const CORNERS: Corner[] = ["nw", "ne", "sw", "se"];
const HANDLE_PX = 14;

// Invisible corner hit zones — the resize cursor is the only visual cue.
function cornerHandleStyle(corner: Corner): React.CSSProperties {
  return {
    position: "absolute",
    width: HANDLE_PX,
    height: HANDLE_PX,
    top: corner[0] === "n" ? -HANDLE_PX / 2 : undefined,
    bottom: corner[0] === "s" ? -HANDLE_PX / 2 : undefined,
    left: corner[1] === "w" ? -HANDLE_PX / 2 : undefined,
    right: corner[1] === "e" ? -HANDLE_PX / 2 : undefined,
    background: "transparent",
    cursor: corner === "nw" || corner === "se" ? "nwse-resize" : "nesw-resize",
    pointerEvents: "auto",
    touchAction: "none",
    zIndex: 10001,
  };
}

// ---------------------------------------------------------------------------
// Inline title editor
// ---------------------------------------------------------------------------

function TitleEditor({
  note,
  fontSize,
  fontFamily,
  color,
}: {
  note: Note;
  fontSize: number;
  fontFamily: string;
  color: string;
}) {
  const [value, setValue] = useState(note.title);
  const inputRef = useRef<HTMLInputElement>(null);
  const readyRef = useRef(false);
  const updateNote = useNotesStore((s) => s.updateNote);
  const setEditingNote = useUiStore((s) => s.setEditingNote);

  function placeCaretAtEnd() {
    const el = inputRef.current;
    if (!el) return;
    const end = el.value.length;
    el.setSelectionRange(end, end);
  }

  useEffect(() => {
    const id = window.requestAnimationFrame(() => {
      inputRef.current?.focus();
      placeCaretAtEnd();
      readyRef.current = true;
    });
    // The pointerup that finished the double-click can select the title
    // after focus. Put the caret back at the end once that event lands.
    function onUp() {
      placeCaretAtEnd();
      window.removeEventListener("pointerup", onUp, true);
    }
    window.addEventListener("pointerup", onUp, true);
    return () => {
      window.cancelAnimationFrame(id);
      window.removeEventListener("pointerup", onUp, true);
    };
  }, []);

  function commit() {
    updateNote(note.id, { title: value.trim() });
    setEditingNote(null);
  }

  return (
    <input
      ref={inputRef}
      data-note-interactive=""
      autoFocus
      aria-label="Note title"
      value={value}
      onChange={(e) => setValue(e.target.value)}
      onPointerDown={(e) => e.stopPropagation()}
      onBlur={() => {
        if (!readyRef.current) {
          inputRef.current?.focus();
          return;
        }
        commit();
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter") commit();
        if (e.key === "Escape") setEditingNote(null);
      }}
      style={{
        width: "100%",
        textAlign: "center",
        fontSize,
        fontFamily,
        fontWeight: 600,
        color,
        caretColor: color,
        background: "transparent",
        border: "none",
        outline: "none",
        boxShadow: "none",
        padding: 0,
        margin: 0,
        lineHeight: 1,
        appearance: "none",
        WebkitAppearance: "none",
        boxSizing: "border-box",
      }}
    />
  );
}
