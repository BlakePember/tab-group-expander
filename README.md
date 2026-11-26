# TabGroup Expander

A lightweight Chrome Extension (Manifest V3) that lets you quickly extend and shrink Chrome tab groups using keyboard shortcuts—mimicking the feel of dragging a tab group's border across adjacent tabs.

## Features

- **Extend Group Right** (`Alt+Shift+Right` / `Option+Shift+Right`): Absorbs the tab immediately to the right of the active tab's group. If the active tab isn't grouped yet, creates a new group with the active tab and its right neighbor.
- **Extend Group Left** (`Alt+Shift+Left` / `Option+Shift+Left`): Absorbs the tab immediately to the left of the active tab's group. If the active tab isn't grouped yet, creates a new group with the active tab and its left neighbor.
- **Shrink Group Right** (`Alt+Shift+Down` / `Option+Shift+Down`): Ungroups the rightmost tab of the active tab's group.
- **Quick-Action Popup**: View live bound shortcuts, trigger all three actions with one click, and jump straight to Chrome's shortcut editor.
- **Minimal Permissions**: Uses only `tabs` and `tabGroups`—no host permissions, no tracking, and no network access.

## Keyboard Shortcuts

| Action | Windows / Linux | macOS |
| --- | --- | --- |
| Extend Group Right | `Alt+Shift+Right` | `Option+Shift+Right` (`⌥⇧→`) |
| Extend Group Left | `Alt+Shift+Left` | `Option+Shift+Left` (`⌥⇧←`) |
| Shrink Group Right | `Alt+Shift+Down` | `Option+Shift+Down` (`⌥⇧↓`) |

> **Customize shortcuts:** Click the extension icon and select **Customize Shortcuts**, or open `chrome://extensions/shortcuts` directly in Chrome.

## Edge Cases Handled

- **Pinned tabs:** Pinned tabs cannot be grouped in Chrome; extending from or into a pinned tab exits cleanly without errors.
- **Window boundaries:** Attempting to extend past index `0` or the last tab in the window is a safe no-op.
- **Other tab groups:** If the adjacent tab already belongs to a different group, TabGroup Expander stops cleanly instead of stealing it.
- **Multi-window safety:** All queries are strictly scoped to `{ currentWindow: true }`.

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
  -Path manifest.json, background.js, popup.html, popup.css, popup.js, icons `
  -DestinationPath tab-group-expander.zip `
  -Force
```

### Bash (macOS / Linux)

```bash
zip -r tab-group-expander.zip \
  manifest.json background.js popup.html popup.css popup.js icons/
```

### Submitting to the Chrome Web Store

1. Go to the [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole).
2. Click **New Item** and upload `tab-group-expander.zip`.
3. Fill in the store listing details and privacy disclosures:
   - **`tabs` permission justification:** Needed to inspect tab order, pinned state, and active tab in the current window, group/ungroup adjacent tabs, and open `chrome://extensions/shortcuts` from the popup.
   - **`tabGroups` permission justification:** Needed to check tab group membership via `chrome.tabGroups.TAB_GROUP_ID_NONE` and manage tab group boundaries.
   - **Data collection:** No user data is collected, stored, or transmitted.

## Project Structure

```text
tab-group-expander/
├── manifest.json     # Manifest V3 config, permissions, and keyboard commands
├── background.js     # Service worker (ES module) handling tab group logic
├── popup.html        # Popup UI markup
├── popup.css         # Minimal dark/light adaptive styling
├── popup.js          # Dynamic shortcut display and quick-action triggers
├── icons/
│   ├── icon16.png    # 16x16 toolbar icon
│   ├── icon48.png    # 48x48 extensions page icon
│   └── icon128.png   # 128x128 Chrome Web Store icon
├── README.md
└── .gitignore
```
