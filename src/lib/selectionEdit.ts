// ---------------------------------------------------------------------------
// Delete the current selection as one undo step.
// ---------------------------------------------------------------------------
// Notes with anything nested in them ask first. A selected child of another
// selected note is removed with its parent. Widgets on a note that is being
// deleted go with that note.
// ---------------------------------------------------------------------------

import { historyBatch } from "./history";
import { useNotesStore } from "../store/notesStore";
import { useWidgetsStore } from "../store/widgetsStore";
import { useUiStore } from "../store/uiStore";

function ancestorSelected(noteId: string, selected: Set<string>): boolean {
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

function collectTree(id: string, into: Set<string>) {
  into.add(id);
  for (const child of useNotesStore.getState().getChildren(id)) {
    collectTree(child.id, into);
  }
}

export function deleteCurrentSelection(): "deleted" | "confirm" | "none" {
  const ui = useUiStore.getState();
  const notes = useNotesStore.getState();
  const selected = new Set(ui.selectedNoteIds);
  const noteIds = ui.selectedNoteIds.filter(
    (id) => notes.getNote(id) && !ancestorSelected(id, selected)
  );

  const removedNotes = new Set<string>();
  for (const id of noteIds) collectTree(id, removedNotes);

  const widgetIds = ui.selectedWidgetIds.filter((id) => {
    const widget = useWidgetsStore.getState().getWidget(id);
    return widget !== undefined && !removedNotes.has(widget.noteId);
  });

  if (noteIds.length + widgetIds.length === 0) return "none";

  let descendants = 0;
  for (const id of noteIds) descendants += notes.countDescendants(id);
  if (descendants > 0) {
    ui.openConfirmDelete({ noteIds, widgetIds, descendantCount: descendants });
    return "confirm";
  }

  removeSelection(noteIds, widgetIds);
  return "deleted";
}

export function removeSelection(noteIds: string[], widgetIds: string[]) {
  const notes = useNotesStore.getState();
  const widgets = useWidgetsStore.getState();
  historyBatch(() => {
    for (const id of noteIds) notes.deleteNote(id);
    for (const id of widgetIds) widgets.deleteWidget(id);
  });
  const ui = useUiStore.getState();
  ui.clearSelection();
  ui.closeContextMenu();
  ui.setEditingNote(null);
  ui.setEditingWidget(null);
}
