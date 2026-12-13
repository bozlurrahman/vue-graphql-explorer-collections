// Drag and drop in the collections tree (COL-08), with pointer events (not the HTML5 drag API), so it works the same
// in Vue 2.7 and Vue 3 and in tests. The tree itself is the explorer's `ExplorerTree`; this code only listens on the
// element around it and finds rows by their ARIA role (`treeitem`), in the order the tree renders them. Mouse and
// pen; a touch drag scrolls the list as before (the row menu's Move to… and Move up/down work everywhere).
import { onBeforeUnmount, reactive, watch, type Ref } from 'vue-demi';
import { dropPlace, isSamePlace, zoneAt, type DropPlace, type DropZone } from './drag';
import type { CollectionsState } from './state';

/** Pointer travel before a press becomes a drag, in pixels. */
const THRESHOLD = 5;
/** Hover time over a closed collection or folder before it opens, in milliseconds. */
const OPEN_DELAY = 700;
/** Distance from the list's top or bottom edge that scrolls it while dragging, in pixels. */
const SCROLL_EDGE = 24;

export interface DragView {
  /** The dragged item, while a drag runs. */
  dragId: string | null;
  dragLabel: string;
  /** Pointer, for the label that follows it (viewport coordinates). */
  x: number;
  y: number;
  /** Drop indicator, relative to the tree box: a line (`before`/`after`) or a frame (`inside`). Null: no drop here. */
  indicator: { zone: DropZone; top: number; height: number; left: number } | null;
}

export function useTreeDrag(box: Ref<HTMLElement | null>, rowIds: Ref<string[]>, state: CollectionsState) {
  const view = reactive<DragView>({ dragId: null, dragLabel: '', x: 0, y: 0, indicator: null });
  let start: { id: string; x: number; y: number; pointerId: number } | null = null;
  let place: DropPlace | null = null;
  let suppressClick = false;
  let openTimer: ReturnType<typeof setTimeout> | undefined;
  let openTarget: string | null = null;

  function rowAt(el: Element | null): { id: string; el: HTMLElement } | null {
    const row = el?.closest?.('[role="treeitem"]') as HTMLElement | null;
    if (!row || !box.value?.contains(row)) return null;
    const index = Array.from(box.value.querySelectorAll('[role="treeitem"]')).indexOf(row);
    const id = rowIds.value[index];
    return id ? { id, el: row } : null;
  }

  function clearOpenTimer() {
    clearTimeout(openTimer);
    openTimer = undefined;
    openTarget = null;
  }

  function stop() {
    document.removeEventListener('pointermove', onMove);
    document.removeEventListener('pointerup', onUp);
    document.removeEventListener('pointercancel', cancel);
    document.removeEventListener('keydown', onKey, true);
    clearOpenTimer();
    start = null;
    place = null;
    view.dragId = null;
    view.indicator = null;
    document.body.classList.remove('gx-dragging');
  }

  /** Swallows the click that follows the pointer release; a release outside the tree leaves no click to swallow. */
  function suppressNextClick() {
    suppressClick = true;
    setTimeout(() => (suppressClick = false), 0);
  }

  function cancel() {
    if (view.dragId) suppressNextClick();
    stop();
  }

  function onKey(event: KeyboardEvent) {
    if (event.key !== 'Escape' || !view.dragId) return;
    event.preventDefault();
    event.stopPropagation();
    cancel();
  }

  function onDown(event: PointerEvent) {
    if (event.button !== 0 || event.pointerType === 'touch' || start) return;
    // Searching shows a filtered tree; the row menu still works.
    if (state.search.value.trim()) return;
    const target = event.target as HTMLElement;
    if (target.closest('button, input, a, .graphiql-tree-actions')) return;
    const row = rowAt(target);
    if (!row) return;
    start = { id: row.id, x: event.clientX, y: event.clientY, pointerId: event.pointerId };
    document.addEventListener('pointermove', onMove);
    document.addEventListener('pointerup', onUp);
    document.addEventListener('pointercancel', cancel);
    document.addEventListener('keydown', onKey, true);
  }

  function onMove(event: PointerEvent) {
    if (!start || event.pointerId !== start.pointerId) return;
    if (!view.dragId) {
      if (Math.hypot(event.clientX - start.x, event.clientY - start.y) < THRESHOLD) return;
      view.dragId = start.id;
      view.dragLabel = state.byId.value.get(start.id)?.name ?? '';
      document.body.classList.add('gx-dragging');
    }
    event.preventDefault(); // no text selection
    view.x = event.clientX;
    view.y = event.clientY;
    autoScroll(event.clientY);

    const row = rowAt(document.elementFromPoint(event.clientX, event.clientY));
    const target = row ? state.byId.value.get(row.id) : undefined;
    if (!row || !target || !box.value) {
      place = null;
      view.indicator = null;
      clearOpenTimer();
      return;
    }
    const rect = row.el.getBoundingClientRect();
    const zone = zoneAt(rect.height ? (event.clientY - rect.top) / rect.height : 0.5, target);
    const found = dropPlace(state.nodes.value, start.id, target.id, zone);
    place = found && !isSamePlace(state.nodes.value, start.id, found) ? found : null;
    const boxRect = box.value.getBoundingClientRect();
    const indent = parseFloat(getComputedStyle(row.el).paddingLeft) || 0;
    view.indicator = place
      ? {
          zone,
          top: rect.top - boxRect.top + (zone === 'after' ? rect.height : 0),
          height: zone === 'inside' ? rect.height : 0,
          left: indent,
        }
      : null;

    // Hovering in the middle of a closed collection or folder opens it.
    const closed = target.kind !== 'request' && !state.expanded.value.includes(target.id);
    if (zone === 'inside' && closed && place) {
      if (openTarget !== target.id) {
        clearOpenTimer();
        openTarget = target.id;
        openTimer = setTimeout(() => {
          if (view.dragId && openTarget === target.id) state.toggle(target.id);
          openTarget = null;
        }, OPEN_DELAY);
      }
    } else {
      clearOpenTimer();
    }
  }

  function autoScroll(y: number) {
    const scroller = box.value?.closest('.gx-collections-body') as HTMLElement | null;
    if (!scroller) return;
    const rect = scroller.getBoundingClientRect();
    if (y < rect.top + SCROLL_EDGE) scroller.scrollTop -= 8;
    else if (y > rect.bottom - SCROLL_EDGE) scroller.scrollTop += 8;
  }

  function onUp(event: PointerEvent) {
    if (!start || event.pointerId !== start.pointerId) return;
    const id = start.id;
    const target = place;
    const dragged = !!view.dragId;
    stop();
    if (!dragged) return; // a plain click: the tree handles it
    suppressNextClick();
    if (target) void state.place(id, target.parentId, target.index);
  }

  /** The click that ends a drag must not open or toggle the row. */
  function onClickCapture(event: MouseEvent) {
    if (!suppressClick) return;
    suppressClick = false;
    event.stopPropagation();
    event.preventDefault();
  }

  // Native listeners, not Vue ones on the box: Vue 3 ignores an event whose first Vue handler ran in the same
  // millisecond as the target's handler was attached, so a Vue capture listener here could swallow a click on a
  // row button that was just rendered.
  watch(
    box,
    (el, old) => {
      old?.removeEventListener('pointerdown', onDown);
      old?.removeEventListener('click', onClickCapture, true);
      el?.addEventListener('pointerdown', onDown);
      el?.addEventListener('click', onClickCapture, true);
    },
    { immediate: true },
  );

  onBeforeUnmount(() => {
    stop();
    box.value?.removeEventListener('pointerdown', onDown);
    box.value?.removeEventListener('click', onClickCapture, true);
  });

  return { view };
}
