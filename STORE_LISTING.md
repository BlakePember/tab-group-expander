# Chrome Web Store Listing — TabGroup Expander

Ready-to-paste copy for the Chrome Web Store Developer Dashboard.

---

## Short Summary

Quickly extend and shrink Chrome tab groups with keyboard shortcuts or by dragging group borders in the Side Panel.

---

## Detailed Description

TabGroup Expander makes resizing Chrome tab groups fast and effortless—without tediously dragging tiny tabs across a crowded tab strip.

### Keyboard Shortcuts
Mimic dragging a tab group's border right from your keyboard:
- **Extend Group Right** (`Alt+Shift+Right` / `Option+Shift+Right`): Absorbs the tab immediately to the right of your active tab's group. If the active tab isn't grouped yet, creates a new group with the active tab and its right neighbor.
- **Extend Group Left** (`Alt+Shift+Left` / `Option+Shift+Left`): Absorbs the tab immediately to the left of your active tab's group, or creates a new group with the left neighbor.
- **Shrink Group Right** (`Alt+Shift+Down` / `Option+Shift+Down`): Ungroups the rightmost tab of the active tab's group.

All shortcuts can be customized anytime via Chrome's shortcut manager (`chrome://extensions/shortcuts`), accessible directly from the extension popup.

### Interactive Drag Side Panel
Prefer using your mouse? Click **Open Drag Panel** in the popup to open a clean, real-time vertical tab strip in Chrome's Side Panel:
- Displays your current window's tabs with favicons, titles, active-tab highlighting, and a separate compact section for pinned tabs.
- Wraps every tab group in its native Chrome color and title with interactive top and bottom drag handles.
- Drag a group's top or bottom edge up or down to expand into adjacent ungrouped tabs or shrink tabs out of the group in real time, complete with a live outline preview.
- Click any tab in the panel to jump straight to it, and watch the strip stay continuously synced with Chrome's tab bar.

### Built for Safety & Simplicity
- **Respects pinned tabs:** Pinned tabs are never modified or grouped.
- **Protects neighboring groups:** Expanding always stops cleanly at the border of another tab group rather than stealing its tabs.
- **Window-scoped:** Actions only affect your current Chrome window.
- **Minimal & private:** Dark-mode friendly, zero tracking, zero external network requests, and minimal browser permissions.

---

## Single Purpose Statement

TabGroup Expander's sole purpose is to help users expand and shrink Chrome tab groups across adjacent tabs in the current browser window via keyboard shortcuts and an interactive Side Panel border-drag interface.

---

## Permission Justifications

### `tabs`
Required to read tab ordering, active state, pinned status, titles, and favicons in the current browser window; to add or remove adjacent tabs from tab groups (`chrome.tabs.group` / `chrome.tabs.ungroup`); to focus a tab when clicked in the Side Panel (`chrome.tabs.update`); to open Chrome's shortcut settings page (`chrome://extensions/shortcuts`) when the user clicks "Customize Shortcuts"; and to keep the Side Panel synchronized via `chrome.tabs` events.

### `tabGroups`
Required to identify tab group membership (`chrome.tabGroups.TAB_GROUP_ID_NONE`), read group titles, colors, and collapsed states in the current window (`chrome.tabGroups.query`), and keep the Side Panel synchronized with native tab group changes via `chrome.tabGroups` events.

### `sidePanel`
Required to register and open the vertical drag-to-resize tab strip in Chrome's Side Panel (`chrome.sidePanel.open`) when the user clicks "Open Drag Panel" in the extension popup.

---

## Data Privacy Statement

TabGroup Expander runs 100% locally in your browser. It does not collect, store, log, sell, or transmit any user data, browsing history, tab URLs, or analytics. It makes no external network requests and requires no host permissions.
