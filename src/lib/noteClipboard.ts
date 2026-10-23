// ---------------------------------------------------------------------------
// Snapshot / restore a note tree for copy and paste.
// ---------------------------------------------------------------------------
// A copied note includes every nested note plus every widget (text, images,
// …) attached to any of those notes. Interior coordinates stay as they are:
// only the pasted root gets a new parent, position, and size.

import {
  DEFAULT_TEXT_ALIGN,
  DEFAULT_TEXT_COLOR,
  DEFAULT_TEXT_FONT,
  DEFAULT_TEXT_FONT_SIZE,
  DEFAULT_TITLE_COLOR,
  DEFAULT_TITLE_FONT,
  DEFAULT_TITLE_FONT_SIZE,
  INTERIOR_SPAN,
  TITLE_BAR_CELLS,
  type Note,
  type NoteType,
  type TextAlign,
  type Widget,
  type WidgetType,
} from "../types";
import { boxesOverlap, rotatedAabb, squaresOverlap } from "./coordinates";
import { isValidNoteRect, isValidWidgetGeom } from "./noteValidity";
import { useCanvasStore } from "../store/canvasStore";
import { historyBatch } from "./history";
import { useNotesStore } from "../store/notesStore";
import { useUiStore } from "../store/uiStore";
import { useWidgetsStore } from "../store/widgetsStore";

export interface NoteClipboardNote {
  id: string;
  /** Null on the copied root; original parent id on descendants. */
  parentId: string | null;
  x: number;
  y: number;
  size: number;
  type: NoteType;
  color: string;
  title: string;
  titleColor: string;
  titleFontFamily: string;
  titleFontSize: number;
  content: string;
}

export interface NoteClipboardWidget {
  noteId: string;
  type: WidgetType;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  content: string;
  fontFamily: string;
  fontSize: number;
  color: string;
  align: TextAlign;
  imageBlob?: Blob;
  shape?: string;
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  flipH?: boolean;
  flipV?: boolean;
  zIndex: number;
}

export interface NoteClipboard {
  notes: NoteClipboardNote[];
  widgets: NoteClipboardWidget[];
}

/** Several notes and widgets copied together. */
export interface SelectionClipboard {
  notes: NoteClipboard[];
  widgets: NoteClipboardWidget[];
}

function cloneBlob(blob: Blob | undefined): Blob | undefined {
  return blob instanceof Blob ? blob.slice() : undefined;
}

/** Snapshot a single widget so it can be pasted later (or into a note copy). */
export function captureWidgetSnapshot(widget: Widget): NoteClipboardWidget {
  return {
    noteId: widget.noteId,
    type: widget.type,
    x: widget.x,
    y: widget.y,
    width: widget.width,
    height: widget.height,
    rotation: widget.rotation ?? 0,
    content: widget.content ?? "",
    fontFamily: widget.fontFamily ?? DEFAULT_TEXT_FONT,
    fontSize: widget.fontSize ?? DEFAULT_TEXT_FONT_SIZE,
    color: widget.color ?? DEFAULT_TEXT_COLOR,
    align:
      widget.align === "center" || widget.align === "right"
        ? widget.align
        : DEFAULT_TEXT_ALIGN,
    imageBlob: cloneBlob(widget.imageBlob),
    shape: widget.shape,
    fill: widget.fill,
    stroke: widget.stroke,
    strokeWidth: widget.strokeWidth,
    flipH: widget.flipH === true,
    flipV: widget.flipV === true,
    zIndex: typeof widget.zIndex === "number" ? widget.zIndex : 0,
  };
}

export function captureNoteClipboard(noteId: string): NoteClipboard | null {
  const notes = useNotesStore.getState();
  const widgets = useWidgetsStore.getState();
  const root = notes.getNote(noteId);
  if (!root) return null;

  const collected: Note[] = [];
  const queue: string[] = [root.id];
  while (queue.length) {
    const id = queue.shift()!;
    const note = notes.getNote(id);
    if (!note) continue;
    collected.push(note);
    for (const child of notes.getChildren(id)) queue.push(child.id);
  }

  const clipNotes: NoteClipboardNote[] = collected.map((note) => ({
    id: note.id,
    parentId: note.id === root.id ? null : note.parentId,
    x: note.x,
    y: note.y,
    size: note.size,
    type: note.type,
    color: note.color,
    title: note.title ?? "",
    titleColor: note.titleColor ?? DEFAULT_TITLE_COLOR,
    titleFontFamily: note.titleFontFamily ?? DEFAULT_TITLE_FONT,
    titleFontSize: note.titleFontSize ?? DEFAULT_TITLE_FONT_SIZE,
    content: note.content ?? "",
  }));

  const clipWidgets: NoteClipboardWidget[] = [];
  for (const note of collected) {
    for (const widget of widgets.getForNote(note.id)) {
      clipWidgets.push(captureWidgetSnapshot(widget));
    }
  }

  return { notes: clipNotes, widgets: clipWidgets };
}

export function pasteNoteClipboard(
  clip: NoteClipboard,
  parentId: string | null,
  x: number,
  y: number,
  size: number
): Note | null {
  if (clip.notes.length === 0) return null;

  const notes = useNotesStore.getState();
  const parent = parentId ? notes.getNote(parentId) : undefined;
  const rootDepth = parent ? parent.depth + 1 : 0;
  const rootSnap =
    clip.notes.find((note) => note.parentId === null) ?? clip.notes[0];

  const idMap = new Map<string, string>();
  for (const note of clip.notes) idMap.set(note.id, crypto.randomUUID());

  const depthByOldId = new Map<string, number>();
  depthByOldId.set(rootSnap.id, rootDepth);
  for (const note of clip.notes) {
    if (note.id === rootSnap.id) continue;
    const parentDepth =
      note.parentId !== null ? depthByOldId.get(note.parentId) : undefined;
    depthByOldId.set(
      note.id,
      parentDepth !== undefined ? parentDepth + 1 : rootDepth + 1
    );
  }

  const now = new Date();
  const created: Note[] = clip.notes.map((note) => {
    const isRoot = note.id === rootSnap.id;
    return {
      id: idMap.get(note.id)!,
      parentId: isRoot ? parentId : idMap.get(note.parentId ?? "") ?? parentId,
      depth: depthByOldId.get(note.id) ?? rootDepth,
      x: isRoot ? x : note.x,
      y: isRoot ? y : note.y,
      size: isRoot ? size : note.size,
      type: note.type,
      color: note.color,
      title: note.title,
      titleColor: note.titleColor,
      titleFontFamily: note.titleFontFamily,
      titleFontSize: note.titleFontSize,
      content: note.content,
      createdAt: now,
      updatedAt: now,
    };
  });

  const createdWidgets: Widget[] = clip.widgets.flatMap((widget) => {
    const noteId = idMap.get(widget.noteId);
    if (!noteId) return [];
    return [
      {
        id: crypto.randomUUID(),
        noteId,
        type: widget.type,
        x: widget.x,
        y: widget.y,
        width: widget.width,
        height: widget.height,
        rotation: widget.rotation,
        content: widget.content,
        fontFamily: widget.fontFamily,
        fontSize: widget.fontSize,
        color: widget.color,
        align: widget.align,
        imageBlob: cloneBlob(widget.imageBlob),
        shape: widget.shape,
        fill: widget.fill,
        stroke: widget.stroke,
        strokeWidth: widget.strokeWidth,
        flipH: widget.flipH === true,
        flipV: widget.flipV === true,
        zIndex: widget.zIndex,
        createdAt: now,
        updatedAt: now,
      },
    ];
  });

  historyBatch(() => {
    notes.importNotes(created);
    useWidgetsStore.getState().importWidgets(createdWidgets);
  });
  return created.find((note) => note.id === idMap.get(rootSnap.id)) ?? created[0];
}

export function copyNote(noteId: string): boolean {
  const clip = captureNoteClipboard(noteId);
  if (!clip) return false;
  useUiStore.getState().setNoteClipboard(clip);
  return true;
}

export function beginPastePlacement(): boolean {
  const clip = useUiStore.getState().noteClipboard;
  if (!clip || clip.notes.length === 0) return false;
  const ui = useUiStore.getState();
  ui.setToolMenuOpen(false);
  ui.closeContextMenu();
  ui.setSelectedWidget(null);
  useCanvasStore.getState().setPlacementActive(true, "paste");
  return true;
}

/** Copy a single widget (shape / text block / image) to the clipboard. */
export function copyWidget(widgetId: string): boolean {
  const widget = useWidgetsStore.getState().getWidget(widgetId);
  if (!widget) return false;
  useUiStore.getState().setWidgetClipboard(captureWidgetSnapshot(widget));
  return true;
}

/**
 * Paste the copied widget into `noteId`, slightly offset from the original
 * (PowerPoint-style) and clamped to the note's interior. Returns the new
 * widget, which the caller should select.
 */
export function pasteWidgetClipboard(
  clip: NoteClipboardWidget,
  noteId: string,
  offset = 0.5
): Widget {
  const OFFSET = offset;
  const width = Math.min(clip.width, INTERIOR_SPAN);
  const height = Math.min(clip.height, INTERIOR_SPAN - TITLE_BAR_CELLS);
  const x = Math.max(0, Math.min(clip.x + OFFSET, INTERIOR_SPAN - width));
  const y = Math.max(
    TITLE_BAR_CELLS,
    Math.min(clip.y + OFFSET, INTERIOR_SPAN - height)
  );
  return useWidgetsStore.getState().addWidget({
    noteId,
    type: clip.type,
    x,
    y,
    width,
    height,
    rotation: clip.rotation,
    content: clip.content,
    fontFamily: clip.fontFamily,
    fontSize: clip.fontSize,
    color: clip.color,
    align: clip.align,
    imageBlob: cloneBlob(clip.imageBlob),
    shape: clip.shape,
    fill: clip.fill,
    stroke: clip.stroke,
    strokeWidth: clip.strokeWidth,
    flipH: clip.flipH,
    flipV: clip.flipV,
  });
}

function clipboardRoot(clip: NoteClipboard): NoteClipboardNote {
  return clip.notes.find((note) => note.parentId === null) ?? clip.notes[0];
}

function ancestorIsSelected(noteId: string, selected: Set<string>): boolean {
  const notes = useNotesStore.getState();
  let current = notes.getNote(noteId);
  const seen = new Set<string>();
  while (current?.parentId) {
    if (selected.has(current.parentId)) return true;
    if (seen.has(current.parentId)) break;
    seen.add(current.parentId);
    current = notes.getNote(current.parentId);
  }
  return false;
}

/**
 * Copy whatever is selected. One note or one widget keeps the existing
 * paste behavior. Several items are stored together so one paste drops
 * all of them.
 */
export function copyCurrentSelection(): boolean {
  const ui = useUiStore.getState();
  const selectedNotes = new Set(ui.selectedNoteIds);
  const noteIds = ui.selectedNoteIds.filter(
    (id) => !ancestorIsSelected(id, selectedNotes)
  );
  const trees: NoteClipboard[] = [];
  for (const id of noteIds) {
    const tree = captureNoteClipboard(id);
    if (tree) trees.push(tree);
  }
  const coveredNotes = new Set<string>();
  for (const tree of trees) {
    for (const note of tree.notes) coveredNotes.add(note.id);
  }
  const widgets: NoteClipboardWidget[] = [];
  for (const id of ui.selectedWidgetIds) {
    const widget = useWidgetsStore.getState().getWidget(id);
    if (!widget || coveredNotes.has(widget.noteId)) continue;
    widgets.push(captureWidgetSnapshot(widget));
  }
  if (trees.length === 0 && widgets.length === 0) return false;
  if (trees.length === 1 && widgets.length === 0) {
    useUiStore.getState().setNoteClipboard(trees[0]);
    return true;
  }
  if (trees.length === 0 && widgets.length === 1) {
    useUiStore.getState().setWidgetClipboard(widgets[0]);
    return true;
  }
  useUiStore.getState().setSelectionClipboard({ notes: trees, widgets });
  return true;
}

function shiftIsLegal(
  clip: SelectionClipboard,
  parentId: string | null,
  dx: number,
  dy: number
): boolean {
  const planned = clip.notes.map((tree) => {
    const root = clipboardRoot(tree);
    return { x: root.x + dx, y: root.y + dy, size: root.size };
  });
  for (let i = 0; i < planned.length; i++) {
    if (!isValidNoteRect(planned[i], parentId)) return false;
    for (let j = 0; j < i; j++) {
      if (squaresOverlap(planned[i], planned[j])) return false;
    }
  }
  if (!parentId) return true;
  for (const widget of clip.widgets) {
    const geom = {
      x: widget.x + dx,
      y: widget.y + dy,
      width: widget.width,
      height: widget.height,
      rotation: widget.rotation,
    };
    if (!isValidWidgetGeom(geom, parentId)) return false;
    const aabb = rotatedAabb(geom.x, geom.y, geom.width, geom.height, geom.rotation);
    for (const note of planned) {
      if (
        boxesOverlap(aabb, {
          x: note.x,
          y: note.y,
          width: note.size,
          height: note.size,
        })
      ) {
        return false;
      }
    }
  }
  return true;
}

function selectionBounds(clip: SelectionClipboard): {
  width: number;
  height: number;
} | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const tree of clip.notes) {
    const root = clipboardRoot(tree);
    minX = Math.min(minX, root.x);
    minY = Math.min(minY, root.y);
    maxX = Math.max(maxX, root.x + root.size);
    maxY = Math.max(maxY, root.y + root.size);
  }
  for (const widget of clip.widgets) {
    const box = rotatedAabb(
      widget.x,
      widget.y,
      widget.width,
      widget.height,
      widget.rotation
    );
    minX = Math.min(minX, box.x);
    minY = Math.min(minY, box.y);
    maxX = Math.max(maxX, box.x + box.width);
    maxY = Math.max(maxY, box.y + box.height);
  }
  if (!Number.isFinite(minX)) return null;
  return { width: Math.max(1, maxX - minX), height: Math.max(1, maxY - minY) };
}

function selectionShift(
  clip: SelectionClipboard,
  parentId: string | null
): { dx: number; dy: number } | null {
  const bounds = selectionBounds(clip);
  if (!bounds) return null;
  const candidates: Array<[number, number]> = [];
  // Jump by the group's own size first so the copy clears the originals,
  // then try smaller steps in case that jump lands on something else.
  for (let n = 1; n <= 6; n++) {
    candidates.push(
      [bounds.width * n, 0],
      [0, bounds.height * n],
      [bounds.width * n, bounds.height * n],
      [-bounds.width * n, 0],
      [0, -bounds.height * n]
    );
  }
  for (let step = 1; step <= 48; step++) {
    candidates.push([step, 0], [0, step], [step, step], [-step, 0], [0, -step]);
  }
  for (const [dx, dy] of candidates) {
    if (dx === 0 && dy === 0) continue;
    if (shiftIsLegal(clip, parentId, dx, dy)) return { dx, dy };
  }
  return null;
}

/**
 * Paste a copied group in one step, keeping the items' layout and sliding
 * the group so it does not land on top of the originals.
 */
export function pasteSelectionClipboard(
  clip: SelectionClipboard,
  parentId: string | null
): { noteIds: string[]; widgetIds: string[] } | null {
  if (clip.notes.length === 0 && (clip.widgets.length === 0 || !parentId)) {
    return null;
  }
  const shift = selectionShift(clip, parentId);
  // No open spot that keeps every note off the originals and off each other.
  if (!shift) return null;
  const { dx, dy } = shift;
  const noteIds: string[] = [];
  const widgetIds: string[] = [];
  historyBatch(() => {
    for (const tree of clip.notes) {
      const root = clipboardRoot(tree);
      const created = pasteNoteClipboard(
        tree,
        parentId,
        root.x + dx,
        root.y + dy,
        root.size
      );
      if (created) noteIds.push(created.id);
    }
    if (parentId) {
      for (const widget of clip.widgets) {
        const created = pasteWidgetClipboard(
          { ...widget, x: widget.x + dx, y: widget.y + dy },
          parentId,
          0
        );
        widgetIds.push(created.id);
      }
    }
  });
  if (noteIds.length + widgetIds.length === 0) return null;
  return { noteIds, widgetIds };
}

/** Note to copy from the current selection or open settings menu. */
export function noteIdForCopy(): string | null {
  const ui = useUiStore.getState();
  if (ui.contextMenu) return ui.contextMenu.noteId;
  if (ui.selectedNoteIds.length === 1 && ui.selectedWidgetIds.length === 0) {
    return ui.selectedNoteIds[0];
  }
  return null;
}
