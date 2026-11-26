/**
 * TabGroup Expander — Popup Script
 *
 * Dynamically displays active chrome.commands bindings, opens Chrome's
 * shortcut settings page, and dispatches quick-action triggers to background.js.
 */

const COMMAND_ORDER = [
  { name: "extend-group-left", label: "Extend Group Left" },
  { name: "extend-group-right", label: "Extend Group Right" },
  { name: "shrink-group-right", label: "Shrink Group Right" },
];

const FEEDBACK_MESSAGES = Object.freeze({
  "extended-right": { text: "Extended group to the right", ok: true },
  "extended-left": { text: "Extended group to the left", ok: true },
  "created-right": { text: "Created new group to the right", ok: true },
  "created-left": { text: "Created new group to the left", ok: true },
  "shrunk-right": { text: "Ungrouped rightmost tab", ok: true },
  "active-tab-pinned": { text: "Pinned tabs cannot be grouped", ok: false },
  "adjacent-tab-pinned": { text: "Stopped before pinned tab", ok: false },
  "adjacent-tab-in-other-group": {
    text: "Stopped before another tab group",
    ok: false,
  },
  "boundary-limit": { text: "Already at the window edge", ok: false },
  "not-in-group": { text: "Active tab is not in a group", ok: false },
  "no-active-tab": { text: "No active tab found", ok: false },
  "api-error": { text: "Could not modify tabs right now", ok: false },
});

const shortcutsListEl = document.getElementById("shortcuts-list");
const statusMessageEl = document.getElementById("status-message");
const openSidePanelBtnEl = document.getElementById("open-sidepanel-btn");
const customizeBtnEl = document.getElementById("customize-shortcuts-btn");
const actionButtons = Array.from(
  document.querySelectorAll(".action-btn[data-command]")
);

let statusClearTimer = null;
let currentWindowId = null;

/**
 * Pre-fetches the current window ID on popup load so chrome.sidePanel.open()
 * can be invoked synchronously inside the click handler without losing the
 * user gesture activation token.
 */
async function resolveCurrentWindowId() {
  try {
    const [activeTab] = await chrome.tabs.query({
      active: true,
      currentWindow: true,
    });
    if (typeof activeTab?.windowId === "number") {
      currentWindowId = activeTab.windowId;
      return;
    }
    const win = await chrome.windows.getCurrent();
    if (typeof win?.id === "number") {
      currentWindowId = win.id;
    }
  } catch (error) {
    console.warn("[TabGroup Expander] Failed to resolve window ID:", error);
  }
}

/**
 * Splits a Chrome shortcut string into individual keycap tokens.
 * Handles both "+"-delimited Windows/Linux strings (e.g., "Alt+Shift+Right")
 * and macOS glyph strings (e.g., "⌥⇧→").
 *
 * @param {string} shortcut
 * @returns {string[]}
 */
function parseShortcutTokens(shortcut) {
  if (!shortcut) {
    return [];
  }
  if (shortcut.includes("+")) {
    return shortcut
      .split("+")
      .map((part) => part.trim())
      .filter(Boolean);
  }
  return Array.from(shortcut).filter((char) => char.trim().length > 0);
}

/**
 * Renders the currently bound shortcuts dynamically from chrome.commands.getAll().
 */
async function renderShortcuts() {
  let registeredCommands = [];
  try {
    registeredCommands = await chrome.commands.getAll();
  } catch (error) {
    console.warn("[TabGroup Expander] Failed to load commands:", error);
  }

  const byName = new Map(
    registeredCommands
      .filter((cmd) => cmd.name && cmd.name !== "_execute_action")
      .map((cmd) => [cmd.name, cmd])
  );

  shortcutsListEl.textContent = "";

  for (const item of COMMAND_ORDER) {
    const registered = byName.get(item.name);
    const shortcutText = registered?.shortcut ?? "";
    const tokens = parseShortcutTokens(shortcutText);

    const row = document.createElement("li");
    row.className = "shortcut-row";

    const nameSpan = document.createElement("span");
    nameSpan.className = "shortcut-name";
    nameSpan.textContent = item.label;

    const keysWrap = document.createElement("span");
    keysWrap.className = "shortcut-keys";

    if (tokens.length === 0) {
      const unset = document.createElement("span");
      unset.className = "kbd-unset";
      unset.textContent = "Not set";
      keysWrap.appendChild(unset);
    } else {
      for (const token of tokens) {
        const kbd = document.createElement("kbd");
        kbd.className = "kbd";
        kbd.textContent = token;
        keysWrap.appendChild(kbd);
      }
    }

    row.append(nameSpan, keysWrap);
    shortcutsListEl.appendChild(row);
  }
}

/**
 * Displays transient feedback below the quick-action buttons.
 *
 * @param {string} text
 * @param {boolean} isOk
 */
function showStatus(text, isOk) {
  if (statusClearTimer !== null) {
    clearTimeout(statusClearTimer);
  }
  statusMessageEl.textContent = text;
  statusMessageEl.dataset.state = isOk ? "ok" : "muted";
  statusClearTimer = setTimeout(() => {
    statusMessageEl.textContent = "";
    delete statusMessageEl.dataset.state;
    statusClearTimer = null;
  }, 2400);
}

/**
 * Triggers a command via the background service worker.
 *
 * @param {string} command
 * @param {HTMLButtonElement} button
 */
async function triggerQuickAction(command, button) {
  button.disabled = true;
  try {
    const response = await chrome.runtime.sendMessage({
      type: "EXECUTE_COMMAND",
      command,
    });
    const key = response?.ok ? response.action : response?.reason;
    const feedback = FEEDBACK_MESSAGES[key];
    if (feedback) {
      showStatus(feedback.text, feedback.ok);
    }
  } catch (error) {
    console.warn("[TabGroup Expander] Quick action error:", error);
    showStatus("Could not run action", false);
  } finally {
    button.disabled = false;
  }
}

for (const button of actionButtons) {
  button.addEventListener("click", () => {
    const { command } = button.dataset;
    if (command) {
      void triggerQuickAction(command, button);
    }
  });
}

openSidePanelBtnEl.addEventListener("click", () => {
  if (!chrome.sidePanel?.open) {
    showStatus("Side Panel requires Chrome 116+", false);
    return;
  }

  const openForWindow = (windowId) => {
    chrome.sidePanel
      .open({ windowId })
      .then(() => {
        window.close();
      })
      .catch((error) => {
        console.warn("[TabGroup Expander] Failed to open side panel:", error);
        showStatus("Could not open Drag Panel", false);
      });
  };

  if (typeof currentWindowId === "number") {
    openForWindow(currentWindowId);
    return;
  }

  // Fallback using callback form to preserve user gesture if clicked before init settled.
  chrome.windows.getCurrent((win) => {
    if (typeof win?.id === "number") {
      openForWindow(win.id);
    } else {
      showStatus("Could not determine current window", false);
    }
  });
});

customizeBtnEl.addEventListener("click", () => {
  chrome.tabs.create({ url: "chrome://extensions/shortcuts" });
});

void resolveCurrentWindowId();
void renderShortcuts();
