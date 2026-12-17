# BU Deadline Tracker — Chrome Extension

A Chrome extension (Manifest V3) that reads your **Bahria University LMS** assignments page and puts every
pending deadline in one fast dashboard, with hourly checks and desktop reminders.

## Features

- **One-click scan** of `lms.bahria.edu.pk/Student/Assignments.php`: pulls course, title and due date
- **Popup**: pending assignments sorted by nearest deadline
- **Dashboard page**: full table with refresh, **Export CSV** and clear
- **Reminders**: a `chrome.alarms` job checks deadlines every hour and fires `chrome.notifications`
  for assignments that are due soon
- All data stays local in `chrome.storage.local`. Nothing is sent to any server

## How it works

```
LMS Assignments page ──(content.js scrapes the table)──► background.js (service worker)
                                                           │  stores in chrome.storage.local
                                                           │  hourly alarm → notifications
                                       popup.html / dashboard.html ◄── read & display
```

| File | Role |
|---|---|
| `manifest.json` | MV3 manifest: permissions (`storage`, `tabs`, `scripting`, `alarms`, `notifications`) and LMS host access |
| `background.js` | Service worker: scanning, storage, alarms, notifications |
| `content.js` | Parses the assignments table on the LMS page |
| `popup.html/.js/.css` | Toolbar popup |
| `dashboard.html/.js/.css` | Full-page dashboard with CSV export |

## Install (developer mode)

1. Download or clone this repository.
2. Open `chrome://extensions` and switch on **Developer mode**.
3. Click **Load unpacked** and select the project folder.
4. Log in to the LMS, open **Assignments**, then click the extension and press **Refresh**.

## Notes

- Works only with your own logged-in LMS session; the extension never asks for or stores your password.
- Not affiliated with Bahria University.
