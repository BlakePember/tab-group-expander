# TabGroup Expander

A lightweight Chrome Extension (Manifest V3) that lets you quickly extend and shrink Chrome tab groups using keyboard shortcuts—or by dragging tab group borders directly in Chrome's Side Panel.

## Features

- **Extend Group Right** (`Alt+Shift+Right` / `Option+Shift+Right`): Absorbs the tab immediately to the right of the active tab's group. If the active tab isn't grouped yet, creates a new group with the active tab and its right neighbor.
- **Extend Group Left** (`Alt+Shift+Left` / `Option+Shift+Left`): Absorbs the tab immediately to the left of the active tab's group. If the active tab isn't grouped yet, creates a new group with the active tab and its left neighbor.
- **Shrink Group Right** (`Alt+Shift+Down` / `Option+Shift+Down`): Ungroups the rightmost tab of the active tab's group.
- **Interactive Drag Side Panel**: Open the Side Panel from the popup (**Open Drag Panel**) to view a real-time vertical tab strip mirroring the current window. Drag any tab group's top or bottom edge handle with your mouse to expand or shrink the group across adjacent ungrouped tabs with a live outline preview.
- **Quick-Action Popup**: View live bound shortcuts, trigger all three actions with one click, open the Drag Panel, and jump straight to Chrome's shortcut editor.
- **Minimal Permissions**: Uses only `tabs`, `tabGroups`, and `sidePanel`—no host permissions, no tracking, and no network access.

## Keyboard Shortcuts

| Action | Windows / Linux | macOS |
| --- | --- | --- |
| Extend Group Right | `Alt+Shift+Right` | `Option+Shift+Right` (`⌥⇧→`) |
| Extend Group Left | `Alt+Shift+Left` | `Option+Shift+Left` (`⌥⇧←`) |
| Shrink Group Right | `Alt+Shift+Down` | `Option+Shift+Down` (`⌥⇧↓`) |

> **Customize shortcuts:** Click the extension icon and select **Customize Shortcuts**, or open `chrome://extensions/shortcuts` directly in Chrome.

## Edge Cases Handled

- **Pinned tabs:** Pinned tabs cannot be grouped in Chrome; keyboard commands ignore them cleanly, and the Side Panel keeps them in a separate non-groupable section at the top.
- **Window boundaries:** Attempting to extend past index `0` or the last tab in the window is a safe no-op.
- **Other tab groups:** Both keyboard commands and Side Panel border drags stop cleanly at neighboring tab groups instead of stealing tabs.
- **Group dissolution:** Shrinking away the last tab in a group via keyboard or mouse drag cleanly ends the operation.
- **Multi-window safety:** All tab and group queries are strictly scoped to the current window.

## Load Unpacked (Local Development)

1. Clone or download this repository (`tab-group-expander`).
2. Open Chrome and navigate to `chrome://extensions`.
3. Enable **Developer mode** using the toggle in the top-right corner.
4. Click **Load unpacked** and select the `tab-group-expander` folder (the directory containing `manifest.json`).
5. *(Optional)* Visit `chrome://extensions/shortcuts` to verify or customize the keybindings.

## Package for the Chrome Web Store

Create a `.zip` archive containing only the extension files (excluding `.git`, `.gitignore`, and documentation):

### PowerShell (Windows)

```powershell
Compress-Archive `
  -Path manifest.json, background.js, popup.html, popup.css, popup.js, sidepanel.html, sidepanel.css, sidepanel.js, icons `
  -DestinationPath tab-group-expander.zip `
  -Force
```

### Bash (macOS / Linux)

```bash
zip -r tab-group-expander.zip \
  manifest.json background.js popup.html popup.css popup.js \
  sidepanel.html sidepanel.css sidepanel.js icons/
```

### Submitting to the Chrome Web Store

1. Go to the [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole).
2. Click **New Item** and upload `tab-group-expander.zip`.
3. Fill in the store listing details and privacy disclosures:
   - **`tabs` permission justification:** Needed to inspect tab order, titles, favicons, pinned state, and active tab in the current window, focus clicked tabs, group/ungroup adjacent tabs, and open `chrome://extensions/shortcuts` from the popup.
   - **`tabGroups` permission justification:** Needed to read tab group colors/titles/membership and expand or shrink tab group boundaries.
   - **`sidePanel` permission justification:** Needed to display the vertical drag-to-resize tab strip in Chrome's Side Panel and open it from the popup.
   - **Data collection:** No user data is collected, stored, or transmitted.

## Project Structure

```text
tab-group-expander/
├── manifest.json     # Manifest V3 config, permissions, side_panel, and commands
├── background.js     # Service worker (ES module) handling keyboard & popup commands
├── popup.html        # Popup UI markup
├── popup.css         # Minimal dark/light adaptive popup styling
├── popup.js          # Dynamic shortcut display, quick actions, and Side Panel launcher
├── sidepanel.html    # Side Panel vertical tab strip markup
├── sidepanel.css     # Side Panel dark/light styling & Chrome group color palette
├── sidepanel.js      # Real-time tab sync and pointer-captured border drag logic
├── icons/
│   ├── icon16.png    # 16x16 toolbar icon
│   ├── icon48.png    # 48x48 extensions page icon
│   └── icon128.png   # 128x128 Chrome Web Store icon
├── README.md
└── .gitignore
```
