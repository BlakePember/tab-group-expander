/**
 * TabGroup Expander — Background Service Worker (Manifest V3)
 *
 * Handles keyboard shortcuts (chrome.commands) and popup quick-action messages
 * to extend or shrink Chrome tab groups across adjacent tabs in the current window.
 */

export const COMMANDS = Object.freeze({
  EXTEND_RIGHT: "extend-group-right",
  EXTEND_LEFT: "extend-group-left",
  SHRINK_RIGHT: "shrink-group-right",
});

const VALID_COMMANDS = new Set(Object.values(COMMANDS));

/**
 * Serializes rapid sequential commands so repeated keypresses always read
 * fresh tab strip state after the previous grouping operation finishes.
 */
let commandQueue = Promise.resolve();

/**
 * Returns Chrome's sentinel value representing an ungrouped tab.
 *
 * @param {typeof chrome} api
 * @returns {number}
 */
function getTabGroupIdNone(api) {
  return api.tabGroups?.TAB_GROUP_ID_NONE ?? -1;
}

/**
 * Checks whether a tab currently belongs to a tab group.
 *
 * @param {chrome.tabs.Tab} tab
 * @param {number} noneGroupId
 * @returns {boolean}
 */
function isGrouped(tab, noneGroupId) {
  return typeof tab.groupId === "number" && tab.groupId !== noneGroupId;
}

/**
 * Queries all tabs in the current window sorted left-to-right by strip index,
 * along with the currently active tab.
 *
 * @param {typeof chrome} api
 * @returns {Promise<{ sortedTabs: chrome.tabs.Tab[], activeTab: chrome.tabs.Tab | undefined }>}
 */
async function getCurrentWindowTabs(api) {
  const tabs = await api.tabs.query({ currentWindow: true });
  const sortedTabs = [...tabs].sort((a, b) => a.index - b.index);
  const activeTab = sortedTabs.find((tab) => tab.active);
  return { sortedTabs, activeTab };
}

/**
 * Returns all tabs belonging to a given group, sorted left-to-right.
 *
 * @param {chrome.tabs.Tab[]} sortedTabs
 * @param {number} groupId
 * @returns {chrome.tabs.Tab[]}
 */
function getGroupTabs(sortedTabs, groupId) {
  return sortedTabs.filter((tab) => tab.groupId === groupId);
}

/**
 * Extends the active tab's group by one tab to the left or right, or creates a
 * new group with the active tab and its adjacent neighbor when ungrouped.
 *
 * @param {"left" | "right"} direction
 * @param {typeof chrome} [api=chrome]
 * @returns {Promise<{ ok: boolean, action?: string, reason?: string, groupId?: number, tabId?: number, tabIds?: number[] }>}
 */
export async function extendGroup(direction, api = chrome) {
  const noneGroupId = getTabGroupIdNone(api);
  const { sortedTabs, activeTab } = await getCurrentWindowTabs(api);

  if (!activeTab || typeof activeTab.id !== "number") {
    return { ok: false, reason: "no-active-tab" };
  }

  // Pinned tabs cannot be grouped in Chrome.
  if (activeTab.pinned) {
    return { ok: false, reason: "active-tab-pinned" };
  }

  const offset = direction === "right" ? 1 : -1;
  const activeInGroup = isGrouped(activeTab, noneGroupId);

  let anchorTab = activeTab;
  if (activeInGroup) {
    const groupTabs = getGroupTabs(sortedTabs, activeTab.groupId);
    if (groupTabs.length === 0) {
      return { ok: false, reason: "group-not-found" };
    }
    anchorTab =
      direction === "right"
        ? groupTabs[groupTabs.length - 1]
        : groupTabs[0];
  }

  const targetIndex = anchorTab.index + offset;
  if (targetIndex < 0) {
    return { ok: false, reason: "boundary-limit" };
  }

  const adjacentTab = sortedTabs.find((tab) => tab.index === targetIndex);
  if (!adjacentTab || typeof adjacentTab.id !== "number") {
    return { ok: false, reason: "boundary-limit" };
  }

  // Never attempt to group a pinned tab.
  if (adjacentTab.pinned) {
    return { ok: false, reason: "adjacent-tab-pinned" };
  }

  // Never steal a tab that already belongs to another tab group.
  if (isGrouped(adjacentTab, noneGroupId)) {
    return { ok: false, reason: "adjacent-tab-in-other-group" };
  }

  if (activeInGroup) {
    const groupId = await api.tabs.group({
      groupId: activeTab.groupId,
      tabIds: [adjacentTab.id],
    });
    return {
      ok: true,
      action: direction === "right" ? "extended-right" : "extended-left",
      groupId,
      tabId: adjacentTab.id,
    };
  }

  // Keep tab IDs in ascending strip order when creating a new group.
  const tabIds =
    direction === "right"
      ? [activeTab.id, adjacentTab.id]
      : [adjacentTab.id, activeTab.id];

  const groupOptions = { tabIds };
  if (typeof activeTab.windowId === "number") {
    groupOptions.createProperties = { windowId: activeTab.windowId };
  }

  const groupId = await api.tabs.group(groupOptions);
  return {
    ok: true,
    action: direction === "right" ? "created-right" : "created-left",
    groupId,
    tabIds,
  };
}

/**
 * Shrinks the active tab's group by ungrouping its rightmost tab.
 *
 * @param {typeof chrome} [api=chrome]
 * @returns {Promise<{ ok: boolean, action?: string, reason?: string, groupId?: number, tabId?: number }>}
 */
export async function shrinkGroupRight(api = chrome) {
  const noneGroupId = getTabGroupIdNone(api);
  const { sortedTabs, activeTab } = await getCurrentWindowTabs(api);

  if (!activeTab || typeof activeTab.id !== "number") {
    return { ok: false, reason: "no-active-tab" };
  }

  if (activeTab.pinned || !isGrouped(activeTab, noneGroupId)) {
    return { ok: false, reason: "not-in-group" };
  }

  const groupTabs = getGroupTabs(sortedTabs, activeTab.groupId);
  if (groupTabs.length === 0) {
    return { ok: false, reason: "group-not-found" };
  }

  const rightmostTab = groupTabs[groupTabs.length - 1];
  if (typeof rightmostTab.id !== "number") {
    return { ok: false, reason: "invalid-tab" };
  }

  await api.tabs.ungroup(rightmostTab.id);
  return {
    ok: true,
    action: "shrunk-right",
    groupId: activeTab.groupId,
    tabId: rightmostTab.id,
  };
}

/**
 * Dispatches a TabGroup Expander command name to its corresponding handler.
 *
 * @param {string} command
 * @param {typeof chrome} [api=chrome]
 * @returns {Promise<{ ok: boolean, action?: string, reason?: string }>}
 */
export async function executeCommand(command, api = chrome) {
  switch (command) {
    case COMMANDS.EXTEND_RIGHT:
      return extendGroup("right", api);
    case COMMANDS.EXTEND_LEFT:
      return extendGroup("left", api);
    case COMMANDS.SHRINK_RIGHT:
      return shrinkGroupRight(api);
    default:
      return { ok: false, reason: "unknown-command" };
  }
}

/**
 * Queues a command so overlapping triggers execute sequentially and catches
 * transient tab-strip errors (e.g., while a tab is mid-drag or closing).
 *
 * @param {string} command
 * @param {typeof chrome} [api=chrome]
 * @returns {Promise<{ ok: boolean, action?: string, reason?: string }>}
 */
export function enqueueCommand(command, api = chrome) {
  const run = async () => {
    try {
      return await executeCommand(command, api);
    } catch (error) {
      console.warn(`[TabGroup Expander] Command "${command}" failed:`, error);
      return { ok: false, reason: "api-error" };
    }
  };

  const resultPromise = commandQueue.then(run, run);
  // Keep the queue alive regardless of individual operation outcomes.
  commandQueue = resultPromise.then(
    () => undefined,
    () => undefined
  );
  return resultPromise;
}

// Register Chrome extension event listeners when running in the browser runtime.
if (typeof chrome !== "undefined") {
  chrome.commands?.onCommand?.addListener((command) => {
    if (VALID_COMMANDS.has(command)) {
      void enqueueCommand(command);
    }
  });

  chrome.runtime?.onMessage?.addListener((message, _sender, sendResponse) => {
    if (
      message?.type === "EXECUTE_COMMAND" &&
      typeof message.command === "string" &&
      VALID_COMMANDS.has(message.command)
    ) {
      enqueueCommand(message.command).then(sendResponse);
      return true;
    }
    return false;
  });
}
