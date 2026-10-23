// ---------------------------------------------------------------------------
// uiStore — transient interaction / overlay state (Zustand)
// ---------------------------------------------------------------------------
// Keeps canvasStore focused on the viewport. This holds which note is being
// renamed, the open right-click menu, the delete-confirmation modal, and the
// current multi-selection of notes and text widgets.
// ---------------------------------------------------------------------------

import { create } from "zustand";
import type {
  NoteClipboard,
  NoteClipboardWidget,
  SelectionClipboard,
} from "../lib/noteClipboard";
import type { ScreenRect } from "../types";
import { useNotesStore } from "./notesStore";
import { useWidgetsStore } from "./widgetsStore";

export interface ContextMenuState {
  noteId: string;
  x: number;
  y: number;
}

export interface ConfirmDeleteState {
  noteIds: string[];
  widgetIds: string[];
  descendantCount: number;
}

interface UiStore {
  /** Note currently being renamed (inline title editor), or null */
  editingNoteId: string | null;
  /** Shape whose label is being edited, or null */
  editingWidgetId: string | null;
  /** Open right-click menu, or null */
  contextMenu: ContextMenuState | null;
  /** Open delete-confirmation modal, or null */
  confirmDelete: ConfirmDeleteState | null;
  /** Whether the settings modal is open */
  settingsOpen: boolean;
  /** Notes currently being dragged or resized — rendered above siblings */
  liftedNoteIds: string[];
  /** Notes in the current selection */
  selectedNoteIds: string[];
  /** Text widgets in the current selection */
  selectedWidgetIds: string[];
  /** Primary selected widget (last clicked) — drives the text toolbar */
  selectedWidgetId: string | null;
  /** True while a group/item drag is in an illegal spot */
  selectionInvalid: boolean;
  /** Whether the + tool tray is expanded */
  toolMenuOpen: boolean;
  /** Copied note tree (nested notes + widgets), or null */
  noteClipboard: NoteClipboard | null;
  /** Copied single widget (shape / text / image), or null */
  widgetClipboard: NoteClipboardWidget | null;
  /** Copied group of notes and widgets, or null */
  selectionClipboard: SelectionClipboard | null;
  /** Drag-a-box selection mode */
  marqueeActive: boolean;
  /** Screen rectangle of the box currently being dragged, or null */
  marqueeRect: ScreenRect | null;
  /** Whether the shape gallery is open (rises above the tool tray) */
  shapePickerOpen: boolean;
  /** Shape drawn by the next "shape" placement */
  placementShape: string;
  /** Whether the note search bar is expanded */
  searchOpen: boolean;

  setEditingNote: (id: string | null) => void;
  setEditingWidget: (id: string | null) => void;
  openContextMenu: (menu: ContextMenuState) => void;
  closeContextMenu: () => void;
  openConfirmDelete: (state: ConfirmDeleteState) => void;
  closeConfirmDelete: () => void;
  setSettingsOpen: (open: boolean) => void;
  setLiftedNotes: (ids: string[]) => void;
  setSelectedWidget: (id: string | null) => void;
  selectNote: (id: string, additive: boolean) => void;
  selectWidget: (id: string, additive: boolean) => void;
  clearSelection: () => void;
  setSelection: (noteIds: string[], widgetIds: string[]) => void;
  pruneSelection: (frameId: string | null) => void;
  setSelectionInvalid: (invalid: boolean) => void;
  setToolMenuOpen: (open: boolean) => void;
  setNoteClipboard: (clip: NoteClipboard | null) => void;
  setWidgetClipboard: (clip: NoteClipboardWidget | null) => void;
  setSelectionClipboard: (clip: SelectionClipboard | null) => void;
  setMarqueeActive: (active: boolean) => void;
  setMarqueeRect: (rect: ScreenRect | null) => void;
  setShapePickerOpen: (open: boolean) => void;
  setPlacementShape: (shape: string) => void;
  setSearchOpen: (open: boolean) => void;
}

function toggleId(list: string[], id: string): string[] {
  return list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
}

export const useUiStore = create<UiStore>((set, get) => ({
  editingNoteId: null,
  editingWidgetId: null,
  contextMenu: null,
  confirmDelete: null,
  settingsOpen: false,
  liftedNoteIds: [],
  selectedNoteIds: [],
  selectedWidgetIds: [],
  selectedWidgetId: null,
  selectionInvalid: false,
  toolMenuOpen: false,
  noteClipboard: null,
  widgetClipboard: null,
  selectionClipboard: null,
  marqueeActive: false,
  marqueeRect: null,
  shapePickerOpen: false,
  placementShape: "rectangle",
  searchOpen: false,

  setEditingNote(id) {
    set({
      editingNoteId: id,
      editingWidgetId: id ? null : get().editingWidgetId,
    });
  },
  setEditingWidget(id) {
    set({
      editingWidgetId: id,
      editingNoteId: id ? null : get().editingNoteId,
    });
  },
  openContextMenu(menu) {
    set({ contextMenu: menu });
  },
  closeContextMenu() {
    set({ contextMenu: null });
  },
  openConfirmDelete(state) {
    set({ confirmDelete: state, contextMenu: null });
  },
  closeConfirmDelete() {
    set({ confirmDelete: null });
  },
  setSettingsOpen(open) {
    set({ settingsOpen: open });
  },
  setLiftedNotes(ids) {
    set({ liftedNoteIds: ids });
  },
  setSelectedWidget(id) {
    if (!id) {
      set({
        selectedWidgetId: null,
        selectedWidgetIds: [],
        selectedNoteIds: [],
        selectionInvalid: false,
      });
      return;
    }
    set({
      selectedWidgetId: id,
      selectedWidgetIds: [id],
      selectedNoteIds: [],
      selectionInvalid: false,
    });
  },
  selectNote(id, additive) {
    if (additive) {
      const selectedNoteIds = toggleId(get().selectedNoteIds, id);
      set({ selectedNoteIds, selectionInvalid: false });
      return;
    }
    set({
      selectedNoteIds: [id],
      selectedWidgetIds: [],
      selectedWidgetId: null,
      selectionInvalid: false,
    });
  },
  selectWidget(id, additive) {
    if (additive) {
      const selectedWidgetIds = toggleId(get().selectedWidgetIds, id);
      set({
        selectedWidgetIds,
        selectedWidgetId: selectedWidgetIds[selectedWidgetIds.length - 1] ?? null,
        selectionInvalid: false,
      });
      return;
    }
    set({
      selectedWidgetIds: [id],
      selectedWidgetId: id,
      selectedNoteIds: [],
      selectionInvalid: false,
    });
  },
  clearSelection() {
    set({
      selectedNoteIds: [],
      selectedWidgetIds: [],
      selectedWidgetId: null,
      selectionInvalid: false,
    });
  },
  setSelection(noteIds, widgetIds) {
    set({
      selectedNoteIds: noteIds,
      selectedWidgetIds: widgetIds,
      selectedWidgetId: widgetIds[widgetIds.length - 1] ?? null,
      selectionInvalid: false,
    });
  },
  pruneSelection(frameId) {
    const notes = useNotesStore.getState();
    const widgets = useWidgetsStore.getState();
    const { selectedNoteIds, selectedWidgetIds } = get();
    const nextNotes = selectedNoteIds.filter((id) => {
      const n = notes.getNote(id);
      return n !== undefined && n.parentId === frameId;
    });
    const nextWidgets =
      frameId === null
        ? []
        : selectedWidgetIds.filter((id) => {
            const w = widgets.getWidget(id);
            return w !== undefined && w.noteId === frameId;
          });
    set({
      selectedNoteIds: nextNotes,
      selectedWidgetIds: nextWidgets,
      selectedWidgetId: nextWidgets[nextWidgets.length - 1] ?? null,
    });
  },
  setSelectionInvalid(invalid) {
    set({ selectionInvalid: invalid });
  },
  setToolMenuOpen(open) {
    set({ toolMenuOpen: open });
  },
  // Copying a note replaces a copied widget and vice versa, so Ctrl+V always
  // pastes whichever was copied last.
  setNoteClipboard(clip) {
    set({
      noteClipboard: clip,
      widgetClipboard: clip ? null : get().widgetClipboard,
      selectionClipboard: clip ? null : get().selectionClipboard,
    });
  },
  setWidgetClipboard(clip) {
    set({
      widgetClipboard: clip,
      noteClipboard: clip ? null : get().noteClipboard,
      selectionClipboard: clip ? null : get().selectionClipboard,
    });
  },
  setSelectionClipboard(clip) {
    set({
      selectionClipboard: clip,
      noteClipboard: clip ? null : get().noteClipboard,
      widgetClipboard: clip ? null : get().widgetClipboard,
    });
  },
  setMarqueeActive(active) {
    set({ marqueeActive: active, marqueeRect: active ? get().marqueeRect : null });
  },
  setMarqueeRect(rect) {
    set({ marqueeRect: rect });
  },
  setShapePickerOpen(open) {
    set({ shapePickerOpen: open });
  },
  setPlacementShape(shape) {
    set({ placementShape: shape });
  },
  setSearchOpen(open) {
    set({ searchOpen: open });
  },
}));
