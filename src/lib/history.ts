// ---------------------------------------------------------------------------
// Undo / redo for committed canvas edits.
// ---------------------------------------------------------------------------
// Live drags update the cache only. A history entry is recorded when that
// change is saved (move, resize, create, delete, paste, style, text). One
// gesture that saves several notes is a single step. Ctrl+Z walks backward,
// Ctrl+Shift+Z and Ctrl+Y walk forward.
// ---------------------------------------------------------------------------

import type { Note, Widget } from "../types";
import { useNotesStore } from "../store/notesStore";
import { useWidgetsStore } from "../store/widgetsStore";

const MAX_STEPS = 100;
const COALESCE_MS = 800;

interface NoteChange {
  before: Note | null;
  after: Note | null;
}

interface WidgetChange {
  before: Widget | null;
  after: Widget | null;
}

interface HistoryEntry {
  notes: Map<string, NoteChange>;
  widgets: Map<string, WidgetChange>;
  time: number;
  structural: boolean;
}

const committedNotes = new Map<string, Note>();
const committedWidgets = new Map<string, Widget>();
const undoStack: HistoryEntry[] = [];
const redoStack: HistoryEntry[] = [];

let applying = false;
let depth = 0;
let pending: HistoryEntry | null = null;

function cloneNote(note: Note): Note {
  return {
    id: note.id,
    parentId: note.parentId,
    depth: note.depth,
    x: note.x,
    y: note.y,
    size: note.size,
    type: note.type,
    color: note.color,
    title: note.title,
    titleColor: note.titleColor,
    titleFontFamily: note.titleFontFamily,
    titleFontSize: note.titleFontSize,
    content: note.content,
    createdAt: new Date(note.createdAt),
    updatedAt: new Date(note.updatedAt),
  };
}

function cloneWidget(widget: Widget): Widget {
  return {
    id: widget.id,
    noteId: widget.noteId,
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
    imageBlob: widget.imageBlob,
    shape: widget.shape,
    fill: widget.fill,
    stroke: widget.stroke,
    strokeWidth: widget.strokeWidth,
    flipH: widget.flipH,
    flipV: widget.flipV,
    zIndex: widget.zIndex,
    createdAt: new Date(widget.createdAt),
    updatedAt: new Date(widget.updatedAt),
  };
}

function sameNote(a: Note | null, b: Note | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.parentId === b.parentId &&
    a.depth === b.depth &&
    a.x === b.x &&
    a.y === b.y &&
    a.size === b.size &&
    a.type === b.type &&
    a.color === b.color &&
    a.title === b.title &&
    a.titleColor === b.titleColor &&
    a.titleFontFamily === b.titleFontFamily &&
    a.titleFontSize === b.titleFontSize &&
    a.content === b.content
  );
}

function sameWidget(a: Widget | null, b: Widget | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.noteId === b.noteId &&
    a.type === b.type &&
    a.x === b.x &&
    a.y === b.y &&
    a.width === b.width &&
    a.height === b.height &&
    a.rotation === b.rotation &&
    a.content === b.content &&
    a.fontFamily === b.fontFamily &&
    a.fontSize === b.fontSize &&
    a.color === b.color &&
    a.align === b.align &&
    a.imageBlob === b.imageBlob &&
    a.shape === b.shape &&
    a.fill === b.fill &&
    a.stroke === b.stroke &&
    a.strokeWidth === b.strokeWidth &&
    a.flipH === b.flipH &&
    a.flipV === b.flipV &&
    a.zIndex === b.zIndex
  );
}

function noteStructural(change: NoteChange): boolean {
  if (!change.before || !change.after) return true;
  return (
    change.before.x !== change.after.x ||
    change.before.y !== change.after.y ||
    change.before.size !== change.after.size ||
    change.before.parentId !== change.after.parentId
  );
}

function widgetStructural(change: WidgetChange): boolean {
  if (!change.before || !change.after) return true;
  return (
    change.before.x !== change.after.x ||
    change.before.y !== change.after.y ||
    change.before.width !== change.after.width ||
    change.before.height !== change.after.height ||
    change.before.rotation !== change.after.rotation ||
    change.before.noteId !== change.after.noteId ||
    change.before.zIndex !== change.after.zIndex
  );
}

function emptyEntry(): HistoryEntry {
  return {
    notes: new Map(),
    widgets: new Map(),
    time: Date.now(),
    structural: false,
  };
}

function pruneEntry(entry: HistoryEntry) {
  for (const [id, change] of entry.notes) {
    if (sameNote(change.before, change.after)) entry.notes.delete(id);
  }
  for (const [id, change] of entry.widgets) {
    if (sameWidget(change.before, change.after)) entry.widgets.delete(id);
  }
  entry.structural =
    [...entry.notes.values()].some(noteStructural) ||
    [...entry.widgets.values()].some(widgetStructural);
}

function canCoalesce(last: HistoryEntry, entry: HistoryEntry): boolean {
  if (last.structural || entry.structural) return false;
  if (Date.now() - last.time > COALESCE_MS) return false;
  for (const id of entry.notes.keys()) {
    if (!last.notes.has(id)) return false;
  }
  for (const id of entry.widgets.keys()) {
    if (!last.widgets.has(id)) return false;
  }
  return entry.notes.size + entry.widgets.size > 0;
}

function absorb(last: HistoryEntry, entry: HistoryEntry) {
  for (const [id, change] of entry.notes) {
    const prev = last.notes.get(id);
    if (prev) prev.after = change.after;
    else last.notes.set(id, change);
  }
  for (const [id, change] of entry.widgets) {
    const prev = last.widgets.get(id);
    if (prev) prev.after = change.after;
    else last.widgets.set(id, change);
  }
  last.time = Date.now();
  pruneEntry(last);
}

function pushEntry(entry: HistoryEntry) {
  pruneEntry(entry);
  if (entry.notes.size + entry.widgets.size === 0) return;
  const last = undoStack[undoStack.length - 1];
  if (last && canCoalesce(last, entry)) {
    absorb(last, entry);
    if (last.notes.size + last.widgets.size === 0) undoStack.pop();
    return;
  }
  undoStack.push(entry);
  if (undoStack.length > MAX_STEPS) undoStack.shift();
  redoStack.length = 0;
}

function stageNote(id: string, before: Note | null, after: Note | null) {
  if (depth > 0 && pending) {
    const existing = pending.notes.get(id);
    if (existing) existing.after = after;
    else pending.notes.set(id, { before, after });
    return;
  }
  const entry = emptyEntry();
  entry.notes.set(id, { before, after });
  pushEntry(entry);
}

function stageWidget(id: string, before: Widget | null, after: Widget | null) {
  if (depth > 0 && pending) {
    const existing = pending.widgets.get(id);
    if (existing) existing.after = after;
    else pending.widgets.set(id, { before, after });
    return;
  }
  const entry = emptyEntry();
  entry.widgets.set(id, { before, after });
  pushEntry(entry);
}

/** Group every record made inside `fn` into one undo step. */
export function historyBatch(fn: () => void) {
  if (applying) {
    fn();
    return;
  }
  const outer = depth === 0;
  depth += 1;
  if (outer) pending = emptyEntry();
  try {
    fn();
  } finally {
    depth -= 1;
    if (outer) {
      const entry = pending;
      pending = null;
      if (entry) pushEntry(entry);
    }
  }
}

export function seedNotes(notes: Note[]) {
  committedNotes.clear();
  for (const note of notes) committedNotes.set(note.id, cloneNote(note));
}

export function seedWidgets(widgets: Widget[]) {
  committedWidgets.clear();
  for (const widget of widgets) committedWidgets.set(widget.id, cloneWidget(widget));
}

/** Remember a note that was just saved. `note` null means it was removed. */
export function recordNote(id: string, note: Note | null) {
  const before = committedNotes.get(id) ?? null;
  const after = note ? cloneNote(note) : null;
  if (sameNote(before, after)) return;
  if (after) committedNotes.set(id, cloneNote(after));
  else committedNotes.delete(id);
  if (applying) return;
  stageNote(id, before ? cloneNote(before) : null, after);
}

/** Remember a widget that was just saved. `widget` null means it was removed. */
export function recordWidget(id: string, widget: Widget | null) {
  const before = committedWidgets.get(id) ?? null;
  const after = widget ? cloneWidget(widget) : null;
  if (sameWidget(before, after)) return;
  if (after) committedWidgets.set(id, cloneWidget(after));
  else committedWidgets.delete(id);
  if (applying) return;
  stageWidget(id, before ? cloneWidget(before) : null, after);
}

function applyEntry(entry: HistoryEntry, side: "before" | "after") {
  const notes = useNotesStore.getState();
  const widgets = useWidgetsStore.getState();

  for (const [id, change] of entry.notes) {
    const snapshot = change[side];
    if (!snapshot) continue;
    if (notes.getNote(id)) notes.updateNote(id, snapshot);
    else notes.importNotes([cloneNote(snapshot)]);
  }
  for (const [id, change] of entry.widgets) {
    const snapshot = change[side];
    if (!snapshot) continue;
    if (widgets.getWidget(id)) widgets.updateWidget(id, snapshot);
    else widgets.importWidgets([cloneWidget(snapshot)]);
  }

  const noteDeletes: string[] = [];
  for (const [id, change] of entry.notes) {
    if (change[side]) continue;
    noteDeletes.push(id);
  }
  const deleteSet = new Set(noteDeletes);
  for (const id of noteDeletes) {
    const live = notes.getNote(id);
    if (!live) continue;
    if (live.parentId && deleteSet.has(live.parentId)) continue;
    notes.deleteNote(id);
  }
  for (const [id, change] of entry.widgets) {
    if (change[side]) continue;
    if (widgets.getWidget(id)) widgets.deleteWidget(id);
  }
}

function step(from: HistoryEntry[], to: HistoryEntry[], side: "before" | "after"): boolean {
  const entry = from.pop();
  if (!entry) return false;
  to.push(entry);
  applying = true;
  try {
    applyEntry(entry, side);
  } finally {
    applying = false;
  }
  return true;
}

export function undo(): boolean {
  return step(undoStack, redoStack, "before");
}

export function redo(): boolean {
  return step(redoStack, undoStack, "after");
}
