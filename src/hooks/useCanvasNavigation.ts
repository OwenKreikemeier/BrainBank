// ---------------------------------------------------------------------------
// useCanvasNavigation — pan, zoom, and placement event handling
// ---------------------------------------------------------------------------
// Attach to the viewport element ref. Two modes:
//
//   Normal mode    — drag pans, wheel zooms (zoom re-bases frames in the store)
//   Placement mode — drag draws a preview; release creates a note, text, or image
//
// Native listeners read live state via getState() so the handlers stay stable
// and never go stale. Pointer-downs that originate on the HUD or a widget are
// ignored, so those elements keep working instead of being hijacked for panning.
// ---------------------------------------------------------------------------

import { useEffect, useRef } from "react";
import { useCanvasStore } from "../store/canvasStore";
import { useNotesStore } from "../store/notesStore";
import { useWidgetsStore } from "../store/widgetsStore";
import { useUiStore } from "../store/uiStore";
import { MIN_WIDGET_CELLS, ZOOM_SENSITIVITY, isWidgetPlacement, type ScreenRect } from "../types";
import { screenToCell, snapSquare, liveSquare, liveRect, noteScreenRect, pointInRect, screenRectsOverlap, rotatedAabb, cellPxFor } from "../lib/coordinates";
import { isValidNoteRect, isValidWidgetGeom } from "../lib/noteValidity";
import { redo, undo } from "../lib/history";
import {
  beginPastePlacement,
  copyCurrentSelection,
  pasteNoteClipboard,
  pasteSelectionClipboard,
  pasteWidgetClipboard,
} from "../lib/noteClipboard";
import { deleteCurrentSelection } from "../lib/selectionEdit";
import {
  DEFAULT_SHAPE_FILL,
  DEFAULT_SHAPE_STROKE,
  DEFAULT_SHAPE_STROKE_WIDTH,
} from "../types";

function isHudTarget(target: EventTarget | null): boolean {
  return (
    target instanceof Element &&
    target.closest(
      "[data-hud], [data-note-interactive], [data-widget-interactive], [data-selection-interactive]"
    ) !== null
  );
}

/**
 * An unselected note title or object. The press still selects it, and a drag
 * pans the canvas. An already selected object keeps its own move/resize drag.
 */
function isSelectAndPanTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  if (
    target.closest(
      "[data-hud], [data-selection-interactive], [data-object-handle]"
    )
  ) {
    return false;
  }
  if (target.closest("input, textarea, [contenteditable='true']")) return false;
  if (!target.closest("[data-note-interactive], [data-widget-interactive]")) {
    return false;
  }
  return target.closest("[data-selected='true']") === null;
}

function isMarqueeBlocked(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  if (
    target.closest(
      "[data-hud], [data-object-handle], [data-selection-interactive]"
    )
  ) {
    return true;
  }
  return target.closest("input, textarea, [contenteditable='true']") !== null;
}

function normalizeScreenRect(
  x0: number,
  y0: number,
  x1: number,
  y1: number
): ScreenRect {
  return {
    x: Math.min(x0, x1),
    y: Math.min(y0, y1),
    w: Math.abs(x1 - x0),
    h: Math.abs(y1 - y0),
  };
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.tagName === "TEXTAREA" || target.tagName === "INPUT") return true;
  return target.isContentEditable;
}

export function useCanvasNavigation(
  viewportRef: React.RefObject<HTMLElement | null>
) {
  const isPanning = useRef(false);
  const isMarquee = useRef(false);
  const marqueeAdditive = useRef(false);
  const marqueeOrigin = useRef({ x: 0, y: 0 });
  const isPanPending = useRef(false);
  const panFromObject = useRef(false);
  const isPlacing = useRef(false);
  const lastPointer = useRef({ x: 0, y: 0 });
  const panOrigin = useRef({ x: 0, y: 0 });
  const anchorCell = useRef({ cx: 0, cy: 0 });

  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const viewport = el;

    const canvas = useCanvasStore.getState;
    const notes = useNotesStore.getState;
    const widgets = useWidgetsStore.getState;
    const ui = useUiStore.getState;

    function updatePlacementPreview(clientX: number, clientY: number) {
      const { pan, zoom, frameId, placementKind } = canvas();
      const current = screenToCell(clientX, clientY, pan, zoom);

      if (isWidgetPlacement(placementKind)) {
        const live = liveRect(anchorCell.current, current);
        const valid =
          frameId !== null &&
          live.width >= MIN_WIDGET_CELLS &&
          live.height >= MIN_WIDGET_CELLS &&
          isValidWidgetGeom({ ...live, rotation: 0 }, frameId);
        canvas().setPlacementPreview(live, valid);
        return;
      }

      const live = liveSquare(anchorCell.current, current);
      const snapped = snapSquare(anchorCell.current, current);
      const valid = isValidNoteRect(snapped, frameId);

      canvas().setPlacementPreview(
        { x: live.x, y: live.y, width: live.size, height: live.size },
        valid
      );
    }

    function beginPan(e: PointerEvent) {
      isPanPending.current = false;
      isPanning.current = true;
      try {
        viewport.setPointerCapture(e.pointerId);
      } catch {
        // Untrusted or already-released pointers can throw; pan still
        // proceeds from bubbled move/up events.
      }
      document.documentElement.classList.add("bb-panning");
      viewport.style.cursor = "grabbing";
    }

    function swallowPanClick(ev: MouseEvent) {
      window.removeEventListener("click", swallowPanClick, true);
      ev.preventDefault();
      ev.stopPropagation();
    }

    function itemsTouching(rect: ScreenRect): { noteIds: string[]; widgetIds: string[] } {
      const { pan, zoom, frameId } = canvas();
      const noteIds: string[] = [];
      for (const note of notes().getChildren(frameId)) {
        if (screenRectsOverlap(rect, noteScreenRect(note, pan, zoom))) {
          noteIds.push(note.id);
        }
      }
      const widgetIds: string[] = [];
      if (frameId) {
        const cellPx = cellPxFor(zoom);
        for (const widget of widgets().getForNote(frameId)) {
          const aabb = rotatedAabb(
            widget.x,
            widget.y,
            widget.width,
            widget.height,
            widget.rotation ?? 0
          );
          const screen: ScreenRect = {
            x: pan.x + aabb.x * cellPx,
            y: pan.y + aabb.y * cellPx,
            w: aabb.width * cellPx,
            h: aabb.height * cellPx,
          };
          if (screenRectsOverlap(rect, screen)) widgetIds.push(widget.id);
        }
      }
      return { noteIds, widgetIds };
    }

    function itemAtPoint(x: number, y: number): { noteIds: string[]; widgetIds: string[] } {
      const { pan, zoom, frameId } = canvas();
      if (frameId) {
        const cellPx = cellPxFor(zoom);
        const stacked = widgets()
          .getForNote(frameId)
          .slice()
          .sort((a, b) => (b.zIndex ?? 0) - (a.zIndex ?? 0));
        for (const widget of stacked) {
          const aabb = rotatedAabb(
            widget.x,
            widget.y,
            widget.width,
            widget.height,
            widget.rotation ?? 0
          );
          const screen: ScreenRect = {
            x: pan.x + aabb.x * cellPx,
            y: pan.y + aabb.y * cellPx,
            w: aabb.width * cellPx,
            h: aabb.height * cellPx,
          };
          if (pointInRect(x, y, screen)) return { noteIds: [], widgetIds: [widget.id] };
        }
      }
      for (const note of notes().getChildren(frameId)) {
        if (pointInRect(x, y, noteScreenRect(note, pan, zoom))) {
          return { noteIds: [note.id], widgetIds: [] };
        }
      }
      return { noteIds: [], widgetIds: [] };
    }

    function commitMarquee(hit: { noteIds: string[]; widgetIds: string[] }, additive: boolean, toggle: boolean) {
      if (!additive) {
        if (hit.noteIds.length + hit.widgetIds.length === 0) ui().clearSelection();
        else ui().setSelection(hit.noteIds, hit.widgetIds);
        return;
      }
      const noteIds = new Set(ui().selectedNoteIds);
      const widgetIds = new Set(ui().selectedWidgetIds);
      for (const id of hit.noteIds) {
        if (toggle && noteIds.has(id)) noteIds.delete(id);
        else noteIds.add(id);
      }
      for (const id of hit.widgetIds) {
        if (toggle && widgetIds.has(id)) widgetIds.delete(id);
        else widgetIds.add(id);
      }
      ui().setSelection([...noteIds], [...widgetIds]);
    }

    function onPointerDown(e: PointerEvent) {
      if (e.button !== 0) return;
      if (ui().marqueeActive && !isMarqueeBlocked(e.target)) {
        e.stopPropagation();
        e.preventDefault();
        isMarquee.current = true;
        marqueeAdditive.current = e.shiftKey;
        marqueeOrigin.current = { x: e.clientX, y: e.clientY };
        ui().setMarqueeRect(null);
        try {
          viewport.setPointerCapture(e.pointerId);
        } catch {
          // Untrusted pointers can throw; the box still tracks bubbled moves.
        }
        return;
      }
      // Selecting an object and dragging should still navigate. Capture waits
      // until the pointer actually moves so a plain click can focus text or
      // open an image.
      if (isSelectAndPanTarget(e.target)) {
        if (e.shiftKey) return;
        isPanPending.current = true;
        panFromObject.current = false;
        lastPointer.current = { x: e.clientX, y: e.clientY };
        panOrigin.current = { x: e.clientX, y: e.clientY };
        return;
      }
      if (isHudTarget(e.target)) return;

      try {
        viewport.setPointerCapture(e.pointerId);
      } catch {
        // Untrusted or already-released pointers can throw; placement/pan
        // still proceeds via the window-level move/up path.
      }

      if (canvas().placementActive) {
        isPlacing.current = true;
        const { pan, zoom } = canvas();
        anchorCell.current = screenToCell(e.clientX, e.clientY, pan, zoom);
        updatePlacementPreview(e.clientX, e.clientY);
        return;
      }

      ui().clearSelection();
      if (ui().shapePickerOpen) ui().setShapePickerOpen(false);

      isPanning.current = true;
      panFromObject.current = false;
      lastPointer.current = { x: e.clientX, y: e.clientY };
      document.documentElement.classList.add("bb-panning");
      viewport.style.cursor = "grabbing";
    }

    function onPointerMove(e: PointerEvent) {
      if (isMarquee.current) {
        const origin = marqueeOrigin.current;
        ui().setMarqueeRect(
          normalizeScreenRect(origin.x, origin.y, e.clientX, e.clientY)
        );
        return;
      }
      if (isPlacing.current) {
        updatePlacementPreview(e.clientX, e.clientY);
        return;
      }
      if (isPanPending.current && !isPanning.current) {
        const dist = Math.hypot(
          e.clientX - panOrigin.current.x,
          e.clientY - panOrigin.current.y
        );
        if (dist >= 4) {
          panFromObject.current = true;
          lastPointer.current = {
            x: panOrigin.current.x,
            y: panOrigin.current.y,
          };
          beginPan(e);
        }
      }
      if (isPanning.current) {
        const dx = e.clientX - lastPointer.current.x;
        const dy = e.clientY - lastPointer.current.y;
        lastPointer.current = { x: e.clientX, y: e.clientY };
        canvas().movePan(dx, dy);
      }
      // Rebase only when nothing is being dragged/resized. Otherwise the
      // cursor leaving a shrinking note can switch frames and unmount it.
      if (
        !canvas().placementActive &&
        ui().liftedNoteIds.length === 0
      ) {
        canvas().settleAt(e.clientX, e.clientY);
        ui().pruneSelection(canvas().frameId);
      }
    }

    function onPointerUp(e: PointerEvent) {
      try {
        viewport.releasePointerCapture(e.pointerId);
      } catch {
        // capture was never taken or already released
      }

      if (isMarquee.current) {
        isMarquee.current = false;
        const origin = marqueeOrigin.current;
        const rect = normalizeScreenRect(origin.x, origin.y, e.clientX, e.clientY);
        ui().setMarqueeRect(null);
        const dragged = rect.w >= 4 || rect.h >= 4;
        const hit = dragged
          ? itemsTouching(rect)
          : itemAtPoint(e.clientX, e.clientY);
        commitMarquee(hit, marqueeAdditive.current, !dragged);
        // One selection, then leave the mode so the next drag can move or pan.
        if (hit.noteIds.length + hit.widgetIds.length > 0) {
          ui().setMarqueeActive(false);
        }
        return;
      }

      if (isPlacing.current) {
        isPlacing.current = false;
        const { pan, zoom, frameId, placementKind, placementValid } = canvas();
        const current = screenToCell(e.clientX, e.clientY, pan, zoom);

        if (isWidgetPlacement(placementKind)) {
          const live = liveRect(anchorCell.current, current);
          if (placementValid && frameId) {
            const isShape = placementKind === "shape";
            const created = widgets().addWidget({
              noteId: frameId,
              type:
                placementKind === "image"
                  ? "image"
                  : isShape
                    ? "shape"
                    : "text",
              x: live.x,
              y: live.y,
              width: live.width,
              height: live.height,
              ...(isShape
                ? {
                    shape: ui().placementShape,
                    fill: DEFAULT_SHAPE_FILL,
                    stroke: DEFAULT_SHAPE_STROKE,
                    strokeWidth: DEFAULT_SHAPE_STROKE_WIDTH,
                    align: "center",
                  }
                : {}),
            });
            ui().setSelectedWidget(created.id);
          }
        } else {
          const snapped = snapSquare(anchorCell.current, current);
          if (placementValid) {
            if (placementKind === "paste") {
              const clip = ui().noteClipboard;
              if (clip) {
                const created = pasteNoteClipboard(
                  clip,
                  frameId,
                  snapped.x,
                  snapped.y,
                  snapped.size
                );
                if (created) ui().selectNote(created.id, false);
              }
            } else {
              const created = notes().addNote({
                parentId: frameId,
                x: snapped.x,
                y: snapped.y,
                size: snapped.size,
              });
              const id = created.id;
              ui().selectNote(id, false);
              requestAnimationFrame(() => {
                requestAnimationFrame(() => {
                  ui().setEditingNote(id);
                });
              });
            }
          }
        }

        canvas().setPlacementActive(false);
        return;
      }

      const pannedObject = panFromObject.current && isPanning.current;
      isPanPending.current = false;
      panFromObject.current = false;
      if (!isPanning.current) return;
      isPanning.current = false;
      document.documentElement.classList.remove("bb-panning");
      viewport.style.cursor = "grab";
      if (pannedObject) {
        window.addEventListener("click", swallowPanClick, true);
      }
    }

    function onWheel(e: WheelEvent) {
      e.preventDefault();
      const { zoom } = canvas();
      const factor = 1 - e.deltaY * ZOOM_SENSITIVITY;
      canvas().zoomAtPoint(zoom * factor, e.clientX, e.clientY);
    }

    function onDoubleClick(e: MouseEvent) {
      if (e.button !== 0) return;
      if (isHudTarget(e.target)) return;
      if (canvas().placementActive) return;
      if (
        ui().editingNoteId ||
        ui().editingWidgetId ||
        ui().settingsOpen ||
        ui().confirmDelete
      ) {
        return;
      }

      const { pan, zoom, frameId } = canvas();
      for (const child of notes().getChildren(frameId)) {
        const rect = noteScreenRect(child, pan, zoom);
        if (pointInRect(e.clientX, e.clientY, rect)) {
          e.preventDefault();
          canvas().enterNote(child.id, e.clientX, e.clientY);
          return;
        }
      }
    }

    function onKeyDown(e: KeyboardEvent) {
      if (ui().editingNoteId || ui().editingWidgetId) return;
      if (e.key === "Escape") {
        if (ui().confirmDelete) {
          ui().closeConfirmDelete();
          return;
        }
        if (ui().searchOpen) {
          ui().setSearchOpen(false);
          return;
        }
        if (canvas().placementActive) {
          canvas().setPlacementActive(false);
          return;
        }
        if (ui().marqueeActive) {
          ui().setMarqueeActive(false);
          return;
        }
        if (ui().shapePickerOpen) {
          ui().setShapePickerOpen(false);
          return;
        }
        if (ui().toolMenuOpen) {
          ui().setToolMenuOpen(false);
          return;
        }
        if (
          ui().selectedWidgetId ||
          ui().selectedNoteIds.length > 0 ||
          ui().selectedWidgetIds.length > 0
        ) {
          ui().clearSelection();
        }
        return;
      }

      if (e.key === "Delete" || e.key === "Backspace") {
        if (isEditableTarget(e.target)) return;
        if (ui().settingsOpen) return;
        e.preventDefault();
        if (ui().confirmDelete) return;
        deleteCurrentSelection();
        return;
      }

      if ((e.ctrlKey || e.metaKey) && !e.altKey) {
        const key = e.key.toLowerCase();
        if (key === "z" || key === "y") {
          if (isEditableTarget(e.target) || ui().settingsOpen || ui().confirmDelete) {
            return;
          }
          e.preventDefault();
          const redoStep = key === "y" || e.shiftKey;
          if (redoStep) redo();
          else undo();
          ui().pruneSelection(canvas().frameId);
          ui().closeContextMenu();
          return;
        }
      }

      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey) {
        if (isEditableTarget(e.target)) return;
        if (ui().settingsOpen || ui().confirmDelete) return;
        const key = e.key.toLowerCase();
        if (key === "c") {
          if (copyCurrentSelection()) e.preventDefault();
          return;
        }
        if (key === "v") {
          const group = ui().selectionClipboard;
          if (group) {
            e.preventDefault();
            const created = pasteSelectionClipboard(group, canvas().frameId);
            if (created) ui().setSelection(created.noteIds, created.widgetIds);
            return;
          }
          const widgetClip = ui().widgetClipboard;
          if (widgetClip) {
            const frameId = canvas().frameId;
            if (!frameId) return; // widgets only live inside a note
            e.preventDefault();
            const created = pasteWidgetClipboard(widgetClip, frameId);
            ui().setSelectedWidget(created.id);
            return;
          }
          if (!ui().noteClipboard) return;
          e.preventDefault();
          beginPastePlacement();
          return;
        }
      }

      if (e.key === "[" || e.key === "]") {
        if (isEditableTarget(e.target)) {
          return;
        }
        if (ui().selectedNoteIds.length + ui().selectedWidgetIds.length !== 1) {
          return;
        }
        const id = ui().selectedWidgetIds[0];
        if (!id) return;
        e.preventDefault();
        if (e.key === "[") {
          widgets().moveWidgetLayer(id, e.shiftKey ? "back" : "backward");
        } else {
          widgets().moveWidgetLayer(id, e.shiftKey ? "front" : "forward");
        }
      }
    }

    viewport.addEventListener("pointerdown", onPointerDown);
    viewport.addEventListener("pointermove", onPointerMove);
    viewport.addEventListener("pointerup", onPointerUp);
    viewport.addEventListener("pointercancel", onPointerUp);
    viewport.addEventListener("wheel", onWheel, { passive: false });
    viewport.addEventListener("dblclick", onDoubleClick);
    window.addEventListener("keydown", onKeyDown);

    return () => {
      document.documentElement.classList.remove("bb-panning");
      window.removeEventListener("click", swallowPanClick, true);
      viewport.removeEventListener("pointerdown", onPointerDown);
      viewport.removeEventListener("pointermove", onPointerMove);
      viewport.removeEventListener("pointerup", onPointerUp);
      viewport.removeEventListener("pointercancel", onPointerUp);
      viewport.removeEventListener("wheel", onWheel);
      viewport.removeEventListener("dblclick", onDoubleClick);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [viewportRef]);
}
