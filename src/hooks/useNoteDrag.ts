// ---------------------------------------------------------------------------
// useNoteDrag — drag a note by its title bar
// ---------------------------------------------------------------------------
// Shift+click toggles the note in the selection. A regular click on an
// unselected note selects it; dragging that same press pans the canvas.
// Dragging an already selected note, from its title or its body, moves every
// selected note and widget together. If any of them would land somewhere
// illegal, the whole group goes back to where it started.
// ---------------------------------------------------------------------------

import { useRef } from "react";
import { useUiStore } from "../store/uiStore";
import { beginGroupDrag } from "../lib/groupOps";
import type { Note } from "../types";

export function useNoteDrag(note: Note) {
  const lastPointerDown = useRef(0);

  function onPointerDown(e: React.PointerEvent) {
    if (e.button !== 0) return;
    e.stopPropagation();

    const ui = useUiStore.getState();
    const now = performance.now();
    // PointerEvent.detail is not a reliable click count, so a second press
    // shortly after the first is treated as the rest of a double-click.
    const secondPress = now - lastPointerDown.current < 500;
    lastPointerDown.current = now;

    if (e.shiftKey) {
      ui.selectNote(note.id, true);
      return;
    }
    const wasSelected = ui.selectedNoteIds.includes(note.id);
    if (!wasSelected) {
      ui.selectNote(note.id, false);
      return;
    }
    // The second press of a double-click must not start a drag.
    if (secondPress || e.detail >= 2) return;

    e.preventDefault();
    beginGroupDrag(e.clientX, e.clientY, e.pointerId);
  }

  return {
    invalid: false,
    dragHandlers: { onPointerDown },
  };
}
