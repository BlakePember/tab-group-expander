/**
 * TabGroup Expander — Drag Side Panel Script
 *
 * Mirrors the current window's tabs and tab groups in real time and supports
 * pointer-captured dragging of any group's top or bottom border to expand or
 * shrink that group across adjacent ungrouped tabs.
 */

export const CHROME_GROUP_COLORS = Object.freeze([
  "grey",
  "blue",
  "red",
  "yellow",
  "green",
  "pink",
  "purple",
  "cyan",
  "orange",
]);

const VALID_COLORS = new Set(CHROME_GROUP_COLORS);
const REFRESH_DEBOUNCE_MS = 45;
const AUTOSCROLL_EDGE_PX = 28;
const AUTOSCROLL_MAX_STEP_PX = 10;
const MIN_PREVIEW_HEIGHT_PX = 28;
const DEFAULT_STATUS_TEXT = "Click a tab to focus · Drag group borders to resize";

/**
 * Normalizes a Chrome tab group color name to one of the 9 supported CSS tokens.
 *
 * @param {string | undefined} color
 * @returns {string}
 */
export function normalizeGroupColor(color) {
  return typeof color === "string" && VALID_COLORS.has(color) ? color : "grey";
}

/**
 * Checks whether a tab currently belongs to a tab group.
 *
 * @param {{ groupId?: number }} tab
 * @param {number} [noneGroupId=-1]
 * @returns {boolean}
 */
export function isTabGrouped(tab, noneGroupId = -1) {
  return typeof tab?.groupId === "number" && tab.groupId !== noneGroupId;
}

/**
 * Splits and structures the window's tabs and groups into a renderable strip model.
 *
 * @param {chrome.tabs.Tab[]} tabs
 * @param {chrome.tabGroups.TabGroup[]} groups
 * @param {number} [noneGroupId=-1]
 */
export function buildStripModel(tabs, groups = [], noneGroupId = -1) {
  const sortedTabs = [...tabs].sort((a, b) => a.index - b.index);
  const pinnedTabs = [];
  const unpinnedTabs = [];

  for (const tab of sortedTabs) {
    if (tab.pinned) {
      pinnedTabs.push(tab);
    } else {
      unpinnedTabs.push(tab);
    }
  }

  const groupMap = new Map();
  for (const group of groups) {
    if (typeof group?.id === "number") {
      groupMap.set(group.id, group);
    }
  }

  const segments = [];
  const groupBounds = new Map();

  let i = 0;
  while (i < unpinnedTabs.length) {
    const tab = unpinnedTabs[i];
    if (!isTabGrouped(tab, noneGroupId)) {
      segments.push({ type: "tab", tab });
      i += 1;
      continue;
    }

    const groupId = tab.groupId;
    const startIdx = i;
    const groupTabs = [];
    while (i < unpinnedTabs.length && unpinnedTabs[i].groupId === groupId) {
      groupTabs.push(unpinnedTabs[i]);
      i += 1;
    }
    const endIdx = i - 1;

    const groupInfo = groupMap.get(groupId) ?? {
      id: groupId,
      title: "",
      color: "grey",
      collapsed: false,
    };

    segments.push({
      type: "group",
      groupId,
      group: {
        ...groupInfo,
        color: normalizeGroupColor(groupInfo.color),
      },
      tabs: groupTabs,
    });

    groupBounds.set(groupId, {
      groupId,
      startIdx,
      endIdx,
      firstTab: groupTabs[0],
      lastTab: groupTabs[groupTabs.length - 1],
      prevTab: startIdx > 0 ? unpinnedTabs[startIdx - 1] : null,
      nextTab: endIdx < unpinnedTabs.length - 1 ? unpinnedTabs[endIdx + 1] : null,
      tabs: groupTabs,
    });
  }

  return {
    sortedTabs,
    pinnedTabs,
    unpinnedTabs,
    segments,
    groupBounds,
    groupCount: groupBounds.size,
  };
}

/**
 * Determines the immediate drag mutation (expand/shrink/blocked/end-drag/none)
 * based on pointer Y relative to adjacent and boundary tab midpoints.
 *
 * @param {{
 *   edge: "top" | "bottom",
 *   groupId: number,
 *   pointerY: number,
 *   unpinnedTabs: chrome.tabs.Tab[],
 *   tabMidpoints: Map<number, number>,
 *   noneGroupId?: number,
 * }} params
 */
export function evaluateDragStep({
  edge,
  groupId,
  pointerY,
  unpinnedTabs,
  tabMidpoints,
  noneGroupId = -1,
}) {
  let startIdx = -1;
  let endIdx = -1;
  for (let i = 0; i < unpinnedTabs.length; i += 1) {
    if (unpinnedTabs[i].groupId === groupId) {
      if (startIdx === -1) startIdx = i;
      endIdx = i;
    }
  }

  if (startIdx === -1) {
    return { type: "end-drag", reason: "group-gone" };
  }

  const groupSize = endIdx - startIdx + 1;
  const firstTab = unpinnedTabs[startIdx];
  const lastTab = unpinnedTabs[endIdx];
  const prevTab = startIdx > 0 ? unpinnedTabs[startIdx - 1] : null;
  const nextTab = endIdx < unpinnedTabs.length - 1 ? unpinnedTabs[endIdx + 1] : null;

  if (edge === "bottom") {
    // Expand down past the midpoint of the next tab below the group.
    if (nextTab && typeof nextTab.id === "number") {
      const nextMid = tabMidpoints.get(nextTab.id);
      if (typeof nextMid === "number" && pointerY > nextMid) {
        if (nextTab.pinned) {
          return { type: "blocked", reason: "pinned" };
        }
        if (isTabGrouped(nextTab, noneGroupId)) {
          return {
            type: "blocked",
            reason: "other-group",
            blockingGroupId: nextTab.groupId,
          };
        }
        return { type: "group", groupId, tabId: nextTab.id };
      }
    }

    // Shrink up past the midpoint of the group's last tab.
    if (typeof lastTab?.id === "number") {
      const lastMid = tabMidpoints.get(lastTab.id);
      if (typeof lastMid === "number" && pointerY < lastMid) {
        return {
          type: "ungroup",
          groupId,
          tabId: lastTab.id,
          dissolvesGroup: groupSize === 1,
        };
      }
    }

    return { type: "none" };
  }

  // edge === "top"
  // Expand up past the midpoint of the previous tab above the group.
  if (prevTab && typeof prevTab.id === "number") {
    const prevMid = tabMidpoints.get(prevTab.id);
    if (typeof prevMid === "number" && pointerY < prevMid) {
      if (prevTab.pinned) {
        return { type: "blocked", reason: "pinned" };
      }
      if (isTabGrouped(prevTab, noneGroupId)) {
        return {
          type: "blocked",
          reason: "other-group",
          blockingGroupId: prevTab.groupId,
        };
      }
      return { type: "group", groupId, tabId: prevTab.id };
    }
  }

  // Shrink down past the midpoint of the group's first tab.
  if (typeof firstTab?.id === "number") {
    const firstMid = tabMidpoints.get(firstTab.id);
    if (typeof firstMid === "number" && pointerY > firstMid) {
      return {
        type: "ungroup",
        groupId,
        tabId: firstTab.id,
        dissolvesGroup: groupSize === 1,
      };
    }
  }

  return { type: "none" };
}

/**
 * Computes clamped content-space bounds for the live drag preview outline.
 *
 * @param {{
 *   edge: "top" | "bottom",
 *   pointerContentY: number,
 *   groupTop: number,
 *   groupBottom: number,
 *   minExpandTop: number,
 *   maxExpandBottom: number,
 * }} params
 */
export function computeDragPreviewBounds({
  edge,
  pointerContentY,
  groupTop,
  groupBottom,
  minExpandTop,
  maxExpandBottom,
}) {
  if (edge === "bottom") {
    const clampedBottom = Math.max(
      groupTop + MIN_PREVIEW_HEIGHT_PX,
      Math.min(pointerContentY, Math.max(groupBottom, maxExpandBottom))
    );
    return {
      top: groupTop,
      height: Math.max(MIN_PREVIEW_HEIGHT_PX, clampedBottom - groupTop),
      hitLimit: pointerContentY > Math.max(groupBottom, maxExpandBottom) + 2,
    };
  }

  const clampedTop = Math.min(
    groupBottom - MIN_PREVIEW_HEIGHT_PX,
    Math.max(pointerContentY, Math.min(groupTop, minExpandTop))
  );
  return {
    top: clampedTop,
    height: Math.max(MIN_PREVIEW_HEIGHT_PX, groupBottom - clampedTop),
    hitLimit: pointerContentY < Math.min(groupTop, minExpandTop) - 2,
  };
}

/**
 * Checks whether a tab's favIconUrl is safe to render in an <img> without extra permissions.
 *
 * @param {string | undefined} url
 * @returns {boolean}
 */
function isLoadableFaviconUrl(url) {
  return (
    typeof url === "string" &&
    (url.startsWith("https://") ||
      url.startsWith("http://") ||
      url.startsWith("data:image/"))
  );
}

/**
 * Creates a clean fallback SVG icon for tabs without a loadable favicon.
 *
 * @returns {HTMLSpanElement}
 */
function createFallbackFavicon() {
  const wrap = document.createElement("span");
  wrap.className = "tab-favicon-fallback";
  wrap.setAttribute("aria-hidden", "true");
  wrap.innerHTML =
    '<svg viewBox="0 0 16 16" fill="none"><circle cx="8" cy="8" r="5.5" stroke="currentColor" stroke-width="1.3"/><path d="M2.8 8h10.4M8 2.5c1.6 1.5 2.4 3.4 2.4 5.5S9.6 12 8 13.5C6.4 12 5.6 10.1 5.6 8S6.4 4 8 2.5z" stroke="currentColor" stroke-width="1.2"/></svg>';
  return wrap;
}

/**
 * Creates a favicon element with automatic graceful fallback on load failure.
 *
 * @param {chrome.tabs.Tab} tab
 * @returns {HTMLElement}
 */
function createFaviconElement(tab) {
  if (!isLoadableFaviconUrl(tab.favIconUrl)) {
    return createFallbackFavicon();
  }
  const img = document.createElement("img");
  img.className = "tab-favicon";
  img.src = tab.favIconUrl;
  img.alt = "";
  img.width = 16;
  img.height = 16;
  img.referrerPolicy = "no-referrer";
  img.addEventListener("error", () => {
    img.replaceWith(createFallbackFavicon());
  });
  return img;
}

// ============================================================================
// Side Panel Runtime Controller (browser environment only)
// ============================================================================

function initSidePanel() {
  const summaryPillEl = document.getElementById("summary-pill");
  const pinnedSectionEl = document.getElementById("pinned-section");
  const pinnedCountEl = document.getElementById("pinned-count");
  const pinnedListEl = document.getElementById("pinned-list");
  const tabStripEl = document.getElementById("tab-strip");
  const tabItemsHostEl = document.getElementById("tab-items-host");
  const dragPreviewEl = document.getElementById("drag-preview");
  const statusBarEl = document.getElementById("status-bar");

  let currentWindowId = null;
  let currentModel = buildStripModel([], [], -1);
  let refreshTimer = null;
  let pendingExternalRefresh = false;
  let autoScrollRaf = null;
  let statusResetTimer = null;

  /**
   * Active drag state tracked independently of re-rendered DOM nodes.
   * Pointer capture stays anchored on #tab-strip for the lifetime of the drag.
   *
   * @type {{
   *   pointerId: number,
   *   groupId: number,
   *   edge: "top" | "bottom",
   *   clientY: number,
   *   inFlight: boolean,
   * } | null}
   */
  let dragState = null;

  function getNoneGroupId() {
    return chrome.tabGroups?.TAB_GROUP_ID_NONE ?? -1;
  }

  function setStatus(text, state = "idle", autoResetMs = 0) {
    if (statusResetTimer !== null) {
      clearTimeout(statusResetTimer);
      statusResetTimer = null;
    }
    statusBarEl.textContent = text;
    if (state === "idle") {
      delete statusBarEl.dataset.state;
    } else {
      statusBarEl.dataset.state = state;
    }
    if (autoResetMs > 0) {
      statusResetTimer = setTimeout(() => {
        statusResetTimer = null;
        if (!dragState) {
          setStatus(DEFAULT_STATUS_TEXT, "idle");
        }
      }, autoResetMs);
    }
  }

  function formatGroupLabel(groupId) {
    const segment = currentModel.segments.find(
      (s) => s.type === "group" && s.groupId === groupId
    );
    const title = segment?.group?.title?.trim();
    return title ? `"${title}"` : "group";
  }

  function createTabRowElement(tab) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "tab-item";
    if (tab.active) {
      btn.classList.add("is-active");
    }
    btn.dataset.tabId = String(tab.id);
    btn.title = tab.title || tab.url || "Tab";

    const favicon = createFaviconElement(tab);
    const titleSpan = document.createElement("span");
    titleSpan.className = "tab-title";
    titleSpan.textContent = tab.title || tab.url || "New Tab";

    btn.append(favicon, titleSpan);
    btn.addEventListener("click", () => {
      if (dragState || typeof tab.id !== "number") return;
      chrome.tabs.update(tab.id, { active: true }).catch((error) => {
        console.warn("[TabGroup Expander] Failed to focus tab:", error);
      });
    });

    return btn;
  }

  function createDragHandle(groupId, edge) {
    const handle = document.createElement("div");
    handle.className = `drag-handle drag-handle-${edge}`;
    handle.dataset.handle = edge;
    handle.dataset.groupId = String(groupId);
    handle.setAttribute("role", "separator");
    handle.setAttribute("aria-orientation", "horizontal");
    handle.setAttribute(
      "aria-label",
      edge === "top"
        ? "Drag to expand or shrink top edge of tab group"
        : "Drag to expand or shrink bottom edge of tab group"
    );
    handle.title =
      edge === "top"
        ? "Drag up to add tab above, down to remove top tab"
        : "Drag down to add tab below, up to remove bottom tab";

    if (
      dragState &&
      dragState.groupId === groupId &&
      dragState.edge === edge
    ) {
      handle.classList.add("is-active-handle");
    }

    const grip = document.createElement("span");
    grip.className = "drag-grip";
    handle.appendChild(grip);
    return handle;
  }

  function renderModel(model) {
    const totalTabs = model.sortedTabs.length;
    const totalGroups = model.groupCount;
    const tabWord = totalTabs === 1 ? "tab" : "tabs";
    const groupWord = totalGroups === 1 ? "group" : "groups";
    summaryPillEl.textContent =
      totalGroups > 0
        ? `${totalTabs} ${tabWord} · ${totalGroups} ${groupWord}`
        : `${totalTabs} ${tabWord}`;

    // Pinned tabs compact section
    if (model.pinnedTabs.length === 0) {
      pinnedSectionEl.hidden = true;
      pinnedListEl.textContent = "";
    } else {
      pinnedSectionEl.hidden = false;
      pinnedCountEl.textContent = String(model.pinnedTabs.length);
      const pinnedFrag = document.createDocumentFragment();
      for (const tab of model.pinnedTabs) {
        const chip = document.createElement("button");
        chip.type = "button";
        chip.className = "pinned-chip";
        if (tab.active) {
          chip.classList.add("is-active");
        }
        chip.setAttribute("role", "listitem");
        chip.title = `Pinned: ${tab.title || tab.url || "Tab"}`;
        chip.setAttribute("aria-label", chip.title);
        chip.appendChild(createFaviconElement(tab));
        chip.addEventListener("click", () => {
          if (dragState || typeof tab.id !== "number") return;
          chrome.tabs.update(tab.id, { active: true }).catch((error) => {
            console.warn("[TabGroup Expander] Failed to focus pinned tab:", error);
          });
        });
        pinnedFrag.appendChild(chip);
      }
      pinnedListEl.replaceChildren(pinnedFrag);
    }

    // Unpinned tabs & group containers
    const hostFrag = document.createDocumentFragment();

    if (model.groupCount === 0 && model.unpinnedTabs.length > 0) {
      const hint = document.createElement("div");
      hint.className = "empty-hint";
      hint.textContent =
        "No tab groups yet. Press Alt+Shift+→/← or create a group in Chrome to drag its borders here.";
      hostFrag.appendChild(hint);
    }

    for (const segment of model.segments) {
      if (segment.type === "tab") {
        hostFrag.appendChild(createTabRowElement(segment.tab));
        continue;
      }

      const groupEl = document.createElement("section");
      groupEl.className = "tab-group";
      groupEl.dataset.groupId = String(segment.groupId);
      groupEl.dataset.color = segment.group.color;
      if (dragState && dragState.groupId === segment.groupId) {
        groupEl.classList.add("is-dragging-group");
      }

      const topHandle = createDragHandle(segment.groupId, "top");

      const header = document.createElement("div");
      header.className = "group-header";

      const titleWrap = document.createElement("div");
      titleWrap.className = "group-title-wrap";

      const dot = document.createElement("span");
      dot.className = "group-dot";
      dot.setAttribute("aria-hidden", "true");

      const titleEl = document.createElement("span");
      titleEl.className = "group-title";
      const rawTitle = segment.group.title?.trim();
      if (rawTitle) {
        titleEl.textContent = rawTitle;
      } else {
        titleEl.textContent = "Untitled group";
        titleEl.classList.add("is-untitled");
      }

      titleWrap.append(dot, titleEl);

      const meta = document.createElement("div");
      meta.className = "group-meta";

      if (segment.group.collapsed) {
        const collapsedBadge = document.createElement("span");
        collapsedBadge.className = "group-badge";
        collapsedBadge.textContent = "Collapsed";
        meta.appendChild(collapsedBadge);
      }

      const countBadge = document.createElement("span");
      countBadge.className = "group-badge";
      countBadge.textContent = String(segment.tabs.length);
      meta.appendChild(countBadge);

      header.append(titleWrap, meta);

      const tabsWrap = document.createElement("div");
      tabsWrap.className = "group-tabs";
      for (const tab of segment.tabs) {
        tabsWrap.appendChild(createTabRowElement(tab));
      }

      const bottomHandle = createDragHandle(segment.groupId, "bottom");

      groupEl.append(topHandle, header, tabsWrap, bottomHandle);
      hostFrag.appendChild(groupEl);
    }

    const savedScrollTop = tabStripEl.scrollTop;
    tabItemsHostEl.replaceChildren(hostFrag);
    tabStripEl.scrollTop = savedScrollTop;
  }

  /**
   * Measures the viewport midpoint (clientY) of every rendered unpinned tab row.
   *
   * @returns {Map<number, number>}
   */
  function measureTabMidpoints() {
    const midpoints = new Map();
    const tabEls = tabItemsHostEl.querySelectorAll(".tab-item[data-tab-id]");
    for (const el of tabEls) {
      const id = Number(el.dataset.tabId);
      if (!Number.isNaN(id)) {
        const rect = el.getBoundingClientRect();
        midpoints.set(id, rect.top + rect.height / 2);
      }
    }
    return midpoints;
  }

  /**
   * Finds the allowed expansion envelope in #tab-strip content coordinates so
   * the live outline preview visually stops at pinned tabs or neighboring groups.
   */
  function computeAllowedPreviewEnvelope(groupId, stripRect, scrollTop) {
    const noneGroupId = getNoneGroupId();
    const bounds = currentModel.groupBounds.get(groupId);
    const groupEl = tabItemsHostEl.querySelector(
      `.tab-group[data-group-id="${groupId}"]`
    );
    if (!bounds || !groupEl) {
      return null;
    }

    const groupRect = groupEl.getBoundingClientRect();
    const groupTop = groupRect.top - stripRect.top + scrollTop;
    const groupBottom = groupRect.bottom - stripRect.top + scrollTop;

    // Walk upwards through contiguous ungrouped tabs to find the top expansion ceiling.
    let minExpandTop = groupTop;
    let topBlocker = currentModel.pinnedTabs.length > 0 ? "pinned" : "edge";
    for (let i = bounds.startIdx - 1; i >= 0; i -= 1) {
      const candidate = currentModel.unpinnedTabs[i];
      if (isTabGrouped(candidate, noneGroupId)) {
        topBlocker = "other-group";
        break;
      }
      const tabEl = tabItemsHostEl.querySelector(
        `.tab-item[data-tab-id="${candidate.id}"]`
      );
      if (tabEl) {
        minExpandTop = tabEl.getBoundingClientRect().top - stripRect.top + scrollTop;
      }
      if (i === 0) {
        topBlocker = currentModel.pinnedTabs.length > 0 ? "pinned" : "edge";
      }
    }

    // Walk downwards through contiguous ungrouped tabs to find the bottom expansion floor.
    let maxExpandBottom = groupBottom;
    let bottomBlocker = "edge";
    for (let i = bounds.endIdx + 1; i < currentModel.unpinnedTabs.length; i += 1) {
      const candidate = currentModel.unpinnedTabs[i];
      if (isTabGrouped(candidate, noneGroupId)) {
        bottomBlocker = "other-group";
        break;
      }
      const tabEl = tabItemsHostEl.querySelector(
        `.tab-item[data-tab-id="${candidate.id}"]`
      );
      if (tabEl) {
        maxExpandBottom =
          tabEl.getBoundingClientRect().bottom - stripRect.top + scrollTop;
      }
    }

    return {
      groupColor: normalizeGroupColor(groupEl.dataset.color),
      groupTop,
      groupBottom,
      minExpandTop,
      maxExpandBottom,
      topBlocker,
      bottomBlocker,
      bounds,
    };
  }

  function clearCandidateHighlights() {
    for (const el of tabItemsHostEl.querySelectorAll(
      ".is-candidate-expand, .is-candidate-shrink"
    )) {
      el.classList.remove("is-candidate-expand", "is-candidate-shrink");
    }
  }

  function updateDragPreview() {
    if (!dragState) {
      dragPreviewEl.hidden = true;
      clearCandidateHighlights();
      return;
    }

    const stripRect = tabStripEl.getBoundingClientRect();
    const scrollTop = tabStripEl.scrollTop;
    const envelope = computeAllowedPreviewEnvelope(
      dragState.groupId,
      stripRect,
      scrollTop
    );
    if (!envelope) {
      dragPreviewEl.hidden = true;
      clearCandidateHighlights();
      return;
    }

    const pointerContentY = dragState.clientY - stripRect.top + scrollTop;
    const preview = computeDragPreviewBounds({
      edge: dragState.edge,
      pointerContentY,
      groupTop: envelope.groupTop,
      groupBottom: envelope.groupBottom,
      minExpandTop: envelope.minExpandTop,
      maxExpandBottom: envelope.maxExpandBottom,
    });

    dragPreviewEl.hidden = false;
    dragPreviewEl.dataset.color = envelope.groupColor;
    dragPreviewEl.dataset.edge = dragState.edge;
    dragPreviewEl.style.top = `${preview.top}px`;
    dragPreviewEl.style.height = `${preview.height}px`;

    // Highlight the tab immediately being hovered toward expand or shrink.
    clearCandidateHighlights();
    const noneGroupId = getNoneGroupId();
    const { bounds } = envelope;
    if (dragState.edge === "bottom") {
      if (
        pointerContentY > envelope.groupBottom &&
        bounds.nextTab &&
        !isTabGrouped(bounds.nextTab, noneGroupId)
      ) {
        tabItemsHostEl
          .querySelector(`.tab-item[data-tab-id="${bounds.nextTab.id}"]`)
          ?.classList.add("is-candidate-expand");
      } else if (pointerContentY < envelope.groupBottom - 16) {
        tabItemsHostEl
          .querySelector(`.tab-item[data-tab-id="${bounds.lastTab.id}"]`)
          ?.classList.add("is-candidate-shrink");
      }
    } else {
      if (
        pointerContentY < envelope.groupTop &&
        bounds.prevTab &&
        !isTabGrouped(bounds.prevTab, noneGroupId)
      ) {
        tabItemsHostEl
          .querySelector(`.tab-item[data-tab-id="${bounds.prevTab.id}"]`)
          ?.classList.add("is-candidate-expand");
      } else if (pointerContentY > envelope.groupTop + 16) {
        tabItemsHostEl
          .querySelector(`.tab-item[data-tab-id="${bounds.firstTab.id}"]`)
          ?.classList.add("is-candidate-shrink");
      }
    }

    // Informative boundary status feedback.
    const blocker =
      dragState.edge === "top" ? envelope.topBlocker : envelope.bottomBlocker;
    if (preview.hitLimit && blocker === "other-group") {
      setStatus("Stopped before neighboring tab group", "blocked");
    } else if (preview.hitLimit && blocker === "pinned") {
      setStatus("Pinned tabs cannot be grouped", "blocked");
    } else {
      const label = formatGroupLabel(dragState.groupId);
      const edgeName = dragState.edge === "top" ? "top" : "bottom";
      setStatus(`Dragging ${label} ${edgeName} border…`, "active");
    }
  }

  function stopAutoScroll() {
    if (autoScrollRaf !== null) {
      cancelAnimationFrame(autoScrollRaf);
      autoScrollRaf = null;
    }
  }

  function runAutoScrollLoop() {
    if (!dragState) {
      stopAutoScroll();
      return;
    }

    const rect = tabStripEl.getBoundingClientRect();
    let delta = 0;

    if (dragState.clientY < rect.top + AUTOSCROLL_EDGE_PX) {
      const ratio = Math.min(
        1,
        (rect.top + AUTOSCROLL_EDGE_PX - dragState.clientY) / AUTOSCROLL_EDGE_PX
      );
      delta = -Math.ceil(ratio * AUTOSCROLL_MAX_STEP_PX);
    } else if (dragState.clientY > rect.bottom - AUTOSCROLL_EDGE_PX) {
      const ratio = Math.min(
        1,
        (dragState.clientY - (rect.bottom - AUTOSCROLL_EDGE_PX)) /
          AUTOSCROLL_EDGE_PX
      );
      delta = Math.ceil(ratio * AUTOSCROLL_MAX_STEP_PX);
    }

    if (delta !== 0) {
      const prevScroll = tabStripEl.scrollTop;
      tabStripEl.scrollTop += delta;
      if (tabStripEl.scrollTop !== prevScroll) {
        updateDragPreview();
        void processDragStep();
      }
    }

    autoScrollRaf = requestAnimationFrame(runAutoScrollLoop);
  }

  function endDrag(finalMessage = null) {
    if (!dragState) return;
    const { pointerId } = dragState;
    dragState = null;

    stopAutoScroll();
    document.body.classList.remove("is-dragging");
    dragPreviewEl.hidden = true;
    clearCandidateHighlights();

    for (const el of tabItemsHostEl.querySelectorAll(
      ".is-dragging-group, .is-active-handle"
    )) {
      el.classList.remove("is-dragging-group", "is-active-handle");
    }

    try {
      if (tabStripEl.hasPointerCapture(pointerId)) {
        tabStripEl.releasePointerCapture(pointerId);
      }
    } catch {
      // Capture may already have been released.
    }

    if (finalMessage) {
      setStatus(finalMessage, "idle", 2200);
    } else {
      setStatus(DEFAULT_STATUS_TEXT, "idle");
    }

    if (pendingExternalRefresh) {
      pendingExternalRefresh = false;
      void refreshStateImmediate();
    }
  }

  async function processDragStep() {
    if (!dragState || dragState.inFlight) {
      return;
    }

    const step = evaluateDragStep({
      edge: dragState.edge,
      groupId: dragState.groupId,
      pointerY: dragState.clientY,
      unpinnedTabs: currentModel.unpinnedTabs,
      tabMidpoints: measureTabMidpoints(),
      noneGroupId: getNoneGroupId(),
    });

    if (step.type === "end-drag") {
      endDrag("Group dissolved");
      return;
    }

    if (step.type === "blocked") {
      setStatus(
        step.reason === "other-group"
          ? "Stopped before neighboring tab group"
          : "Pinned tabs cannot be grouped",
        "blocked"
      );
      return;
    }

    if (step.type === "none") {
      return;
    }

    dragState.inFlight = true;
    let mutated = false;

    try {
      if (step.type === "group") {
        await chrome.tabs.group({
          groupId: step.groupId,
          tabIds: [step.tabId],
        });
        mutated = true;
      } else if (step.type === "ungroup") {
        await chrome.tabs.ungroup(step.tabId);
        mutated = true;
      }

      // Immediately sync fresh Chrome tab/group state after our mutation.
      await refreshStateImmediate();
    } catch (error) {
      console.warn("[TabGroup Expander] Drag resize failed:", error);
      await refreshStateImmediate();
    } finally {
      if (dragState) {
        dragState.inFlight = false;
      }
    }

    if (!dragState) {
      return;
    }

    if (!currentModel.groupBounds.has(dragState.groupId)) {
      endDrag("Group dissolved");
      return;
    }

    updateDragPreview();

    if (pendingExternalRefresh) {
      pendingExternalRefresh = false;
      await refreshStateImmediate();
      if (!dragState) return;
      if (!currentModel.groupBounds.has(dragState.groupId)) {
        endDrag("Group dissolved");
        return;
      }
      updateDragPreview();
    }

    // Catch up smoothly if the user swept across multiple tabs during the async call.
    if (mutated && dragState) {
      void processDragStep();
    }
  }

  async function refreshStateImmediate() {
    if (refreshTimer !== null) {
      clearTimeout(refreshTimer);
      refreshTimer = null;
    }

    try {
      const tabs = await chrome.tabs.query({ currentWindow: true });
      if (tabs.length > 0 && typeof tabs[0].windowId === "number") {
        currentWindowId = tabs[0].windowId;
      } else if (currentWindowId === null && chrome.windows?.getCurrent) {
        const win = await chrome.windows.getCurrent();
        currentWindowId = win?.id ?? null;
      }

      const groupQuery =
        typeof currentWindowId === "number" ? { windowId: currentWindowId } : {};
      const groups = await chrome.tabGroups.query(groupQuery);

      currentModel = buildStripModel(tabs, groups, getNoneGroupId());
      renderModel(currentModel);

      if (dragState) {
        if (!currentModel.groupBounds.has(dragState.groupId)) {
          endDrag("Group dissolved");
        } else {
          updateDragPreview();
        }
      }
    } catch (error) {
      console.warn("[TabGroup Expander] Failed to sync tab strip:", error);
    }
  }

  function scheduleRefresh(windowIdHint) {
    if (
      typeof windowIdHint === "number" &&
      typeof currentWindowId === "number" &&
      windowIdHint !== currentWindowId
    ) {
      return;
    }

    // Avoid racing with an active in-flight group()/ungroup() drag mutation.
    if (dragState?.inFlight) {
      pendingExternalRefresh = true;
      return;
    }

    if (refreshTimer !== null) {
      clearTimeout(refreshTimer);
    }

    refreshTimer = setTimeout(() => {
      refreshTimer = null;
      if (dragState?.inFlight) {
        pendingExternalRefresh = true;
        return;
      }
      void refreshStateImmediate();
    }, REFRESH_DEBOUNCE_MS);
  }

  // Pointer event handlers bound on the persistent #tab-strip container
  tabStripEl.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;

    const handle = event.target.closest?.(".drag-handle[data-handle]");
    if (!handle) return;

    const groupId = Number(handle.dataset.groupId);
    const edge = handle.dataset.handle;
    if (Number.isNaN(groupId) || (edge !== "top" && edge !== "bottom")) {
      return;
    }
    if (!currentModel.groupBounds.has(groupId)) {
      return;
    }

    event.preventDefault();

    dragState = {
      pointerId: event.pointerId,
      groupId,
      edge,
      clientY: event.clientY,
      inFlight: false,
    };

    try {
      tabStripEl.setPointerCapture(event.pointerId);
    } catch {
      // Ignore if synthetic/unsupported pointer cannot be captured.
    }

    document.body.classList.add("is-dragging");
    handle.classList.add("is-active-handle");
    handle.closest(".tab-group")?.classList.add("is-dragging-group");

    updateDragPreview();
    autoScrollRaf = requestAnimationFrame(runAutoScrollLoop);
  });

  tabStripEl.addEventListener("pointermove", (event) => {
    if (!dragState || event.pointerId !== dragState.pointerId) return;
    dragState.clientY = event.clientY;
    updateDragPreview();
    void processDragStep();
  });

  tabStripEl.addEventListener("pointerup", (event) => {
    if (!dragState || event.pointerId !== dragState.pointerId) return;
    endDrag();
  });

  tabStripEl.addEventListener("pointercancel", (event) => {
    if (!dragState || event.pointerId !== dragState.pointerId) return;
    endDrag();
  });

  tabStripEl.addEventListener("lostpointercapture", (event) => {
    if (!dragState || event.pointerId !== dragState.pointerId) return;
    endDrag();
  });

  window.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && dragState) {
      endDrag();
    }
  });

  // Real-time Chrome Tab & TabGroup event subscriptions
  chrome.tabs.onCreated.addListener((tab) => scheduleRefresh(tab?.windowId));
  chrome.tabs.onRemoved.addListener((_tabId, removeInfo) =>
    scheduleRefresh(removeInfo?.windowId)
  );
  chrome.tabs.onMoved.addListener((_tabId, moveInfo) =>
    scheduleRefresh(moveInfo?.windowId)
  );
  chrome.tabs.onUpdated.addListener((_tabId, _changeInfo, tab) =>
    scheduleRefresh(tab?.windowId)
  );
  chrome.tabs.onActivated.addListener((activeInfo) =>
    scheduleRefresh(activeInfo?.windowId)
  );
  chrome.tabs.onAttached.addListener((_tabId, attachInfo) =>
    scheduleRefresh(attachInfo?.newWindowId)
  );
  chrome.tabs.onDetached.addListener((_tabId, detachInfo) =>
    scheduleRefresh(detachInfo?.oldWindowId)
  );

  if (chrome.tabGroups) {
    chrome.tabGroups.onCreated?.addListener((group) =>
      scheduleRefresh(group?.windowId)
    );
    chrome.tabGroups.onUpdated?.addListener((group) =>
      scheduleRefresh(group?.windowId)
    );
    chrome.tabGroups.onRemoved?.addListener((group) =>
      scheduleRefresh(group?.windowId)
    );
    chrome.tabGroups.onMoved?.addListener((group) =>
      scheduleRefresh(group?.windowId)
    );
  }

  void refreshStateImmediate();
}

if (typeof document !== "undefined" && typeof chrome !== "undefined") {
  initSidePanel();
}
