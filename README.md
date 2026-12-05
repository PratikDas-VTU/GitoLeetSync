# GitoLeetSync

[![CI](https://github.com/PratikDas-VTU/GitoLeetSync/actions/workflows/ci.yml/badge.svg)](https://github.com/PratikDas-VTU/GitoLeetSync/actions/workflows/ci.yml)
[![GitHub Release](https://img.shields.io/github/v/release/PratikDas-VTU/GitoLeetSync)](https://github.com/PratikDas-VTU/GitoLeetSync/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/PratikDas-VTU/GitoLeetSync/total)](https://github.com/PratikDas-VTU/GitoLeetSync/releases)
[![GitHub Stars](https://img.shields.io/github/stars/PratikDas-VTU/GitoLeetSync)](https://github.com/PratikDas-VTU/GitoLeetSync/stargazers)
[![License: MIT](https://img.shields.io/badge/License-MIT-teal.svg)](LICENSE)

A zero-backend, open-source Chrome/Chromium Manifest V3 extension that **backfills all of your old LeetCode submissions to GitHub** and **continuously syncs new accepted solutions** in real time.

---

## Features

- **Historical Backfill Studio (`dashboard.html`)**
  - Dry-run scan compares your solved LeetCode problems against your existing GitHub repository tree before uploading anything.
  - Resumable queue saved in `chrome.storage.local` with Pause / Resume / Cancel / Retry Failed controls and automatic rate-limit backoff.
  - **Git Data API** batching (default 25 solutions per commit) to avoid GitHub secondary rate limits, plus **Individual Commits** and **Backdated Historical Commits** (using original LeetCode solve timestamps).
  - Configurable deduplication: *Latest Accepted per Problem + Language*, *Fastest Accepted per Problem*, or *All Accepted Submissions*.
- **Continuous Real-Time + Catch-Up Sync**
  - 3-layer submission detection (`chrome.webRequest.onCompleted`, `MAIN`-world `fetch` + `XMLHttpRequest` hooks, and DOM/URL result observer) with strict per-submission deduplication.
  - Floating **Sync Submission to GitHub** button on LeetCode submission pages (`/problems/<slug>/submissions/<id>/`).
  - Periodic background catch-up checks (`chrome.alarms`, configurable 15m / 30m / 60m / Off).
- **Rich Commits & Portfolio READMEs**
  - Detailed commit subjects (e.g., `[Easy] 0258. Add Digits (Java) - 1 ms (100.00%), 40.8 MB (74.20%)`) and multi-line commit bodies (Problem & Submission links, Runtime/Memory Beats %, Testcases passed, Topics, Acceptance Rate).
  - Per-problem `README.md` with **Solution Performance** table, problem statement, collapsible `<details>` hints, and similar questions.
  - Auto-updated root `README.md` progress summary table (preserving any custom text outside `<!-- GITOLEETSYNC:START -->` / `<!-- GITOLEETSYNC:END -->`).
- **Zero-Backend GitHub Auth**
  - Supports **GitHub Personal Access Token (PAT)** (Classic `repo` or Fine-grained `Contents: Read & write`) and **GitHub OAuth Device Flow** (no `client_secret` or backend server needed).
- **Flexible Repository Layouts & Adaptive Theme**
  - Numbered slug folders (`0001-two-sum/0001-two-sum.py`), Difficulty-grouped (`Easy/0001-two-sum/...`), or Flat (`Easy/0001-two-sum.py`), with a live preview in Settings and Dark/Light theme toggle.

---

## Install

### Option A: Download Pre-built Release (Fastest)
1. Download `gitoleetsync-v*.zip` from [Releases](https://github.com/PratikDas-VTU/GitoLeetSync/releases/latest) and extract it.
2. Open `chrome://extensions` (or `brave://extensions` / `edge://extensions`).
3. Enable **Developer mode**.
4. Click **Load unpacked** and select the extracted folder.

### Option B: Build from Source
```bash
git clone https://github.com/PratikDas-VTU/GitoLeetSync.git
cd GitoLeetSync
npm install
npm run typecheck
npm test
npm run build
npm run package   # builds release/gitoleetsync-v1.0.0.zip from dist/
```
Then load the generated `dist/` folder via **Load unpacked**.

---

## How Syncing Works

1. **LeetCode Session Reuse:** Runs locally in your browser profile using your logged-in `leetcode.com` session (automatically routing API calls through an active `leetcode.com` tab when open, with background fallback).
2. **GitHub Git Data API:** Creates blobs, trees, commits, and updates branch refs atomically—keeping `Code + README.md + NOTES.md + root README.md` in a single clean commit and bypassing stale HTTP ref caches (`cache: 'no-store'`).

---

## Privacy

GitoLeetSync has **no backend servers, no analytics, and no third-party tracking**. Your GitHub token, sync index, and settings remain strictly inside your browser's `chrome.storage.local` and communicate only with `leetcode.com`, `github.com`, and `api.github.com`.

---

## License

[MIT](LICENSE) — Created by **Pratik Das** ([@PratikDas-VTU](https://github.com/PratikDas-VTU)).
