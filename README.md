# GitoLeetSync

[![CI](https://github.com/PratikDas-VTU/GitoLeetSync/actions/workflows/ci.yml/badge.svg)](https://github.com/PratikDas-VTU/GitoLeetSync/actions/workflows/ci.yml)
[![GitHub Release](https://img.shields.io/github/v/release/PratikDas-VTU/GitoLeetSync)](https://github.com/PratikDas-VTU/GitoLeetSync/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/PratikDas-VTU/GitoLeetSync/total)](https://github.com/PratikDas-VTU/GitoLeetSync/releases)
[![GitHub Stars](https://img.shields.io/github/stars/PratikDas-VTU/GitoLeetSync)](https://github.com/PratikDas-VTU/GitoLeetSync/stargazers)
[![License: MIT](https://img.shields.io/badge/License-MIT-teal.svg)](LICENSE)

A zero-backend, open-source Chrome/Chromium Manifest V3 extension that **backfills all of your old LeetCode submissions to GitHub** and **continuously syncs new accepted solutions** in real time.

---

## Product Demo

[![GitoLeetSync Product Demo](./demo/gitoleetsync-preview.gif)](./demo/gitoleetsync-demo.mp4)

> **[▶ Watch the full 1080p narrated demo video with audio (MP4)](./demo/gitoleetsync-demo.mp4)** · **[⬇ Download Extension ZIP (Releases)](https://github.com/PratikDas-VTU/GitoLeetSync/releases/latest)**

---

## Why GitoLeetSync?

| Capability | GitoLeetSync | Typical Sync Extensions |
| --- | --- | --- |
| **Historical Backfill** | Full backlog scan + deduped batch import | New solves only or brittle one-by-one sync |
| **Solve Detection** | **3-layer** (`MAIN` fetch/XHR + `webRequest` + DOM) + background catch-up | Fragile DOM scraping (breaks on LeetCode UI updates) |
| **GitHub Rate Limits** | Atomic **Git Data API** batched commits + Retry-After backoff | Single-file commits prone to secondary `403`/`429` limits |
| **Privacy & Servers** | **100% browser-local** (`chrome.storage.local` only) | External OAuth relay backends |
| **Pricing & License** | **100% Free forever** · MIT Open Source | Freemium tiers / abandoned forks |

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

## Setup Guide

### 1. Sign in to LeetCode
1. Open [leetcode.com](https://leetcode.com) in the **same browser profile** and sign in to your account.
2. Pin **GitoLeetSync** from your browser's Extensions menu and click its toolbar icon.
3. Verify the header shows **`LC: @your_username`** with a green dot *(if it says `Check LC session`, make sure your `leetcode.com` tab is signed in and click the refresh icon `↻` next to it)*.

### 2. Connect Your GitHub Account
In the popup's **1. Connect GitHub** card, choose either method:

#### Option A — Personal Access Token (Fastest)
* **Classic Token (2 clicks):**
  1. Keep **Personal Token** selected and click **Create token** inside the popup (opens GitHub with the `repo` scope pre-checked).
  2. Pick an expiration, click **Generate token**, and copy the `ghp_...` token.
  3. Paste it into GitoLeetSync and click **Verify & Connect GitHub**.
* **Fine-Grained Token (Locked to a single repository):**
  1. Go to GitHub **Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**.
  2. Under **Repository access**, pick **Only select repositories** and choose your solutions repo.
  3. Under **Repository permissions**, set **Contents** to **Read and write** *(also set **Administration: Read and write** if you want to create a brand-new repo from the extension)*.
  4. Copy the `github_pat_...` token, paste it into GitoLeetSync, and click **Verify & Connect GitHub**.

#### Option B — GitHub OAuth Device Flow (No PAT pasting)
1. Go to GitHub **Settings → Developer settings → OAuth Apps → New OAuth App** (set any name and `https://github.com` for Homepage/Callback URL).
2. Check **Enable Device Flow**, save, and copy the **Client ID** (no `client_secret` required).
3. Switch to the **OAuth Device Flow** tab in GitoLeetSync, paste the Client ID, click **Generate Device Code**, then click **Open GitHub Verification** and enter the 8-character code.

### 3. Link or Create Your Target Repository
In **2. Target Repository**:
* Search and click an existing repository, **or**
* Click **New Repo**, enter a name (e.g. `DSA-LeetCode`), choose **Public** or **Private**, and click **Create & Link Repository**.

### 4. Backfill All Old Submissions
1. Click **Sync Studio** in the popup to open the full-page **Historical Backfill** tab.
2. *(Optional)* Adjust **Deduplication**, **Commit Mode** (*Batched*, *Individual Current Date*, or *Backdated Individual*), and **Batch Size** (and customize folder layout or commit message template under **Sync & Repo Settings**).
3. Keep your `leetcode.com` tab open and click **Scan Backlog** to preview what is already in GitHub vs. what needs uploading.
4. Click **Start Import** to push all missing past solutions safely in batches. You can pause, resume, or retry failed items at any time.

### 5. Continuous Live Sync Going Forward
* **Automatic:** Click **Submit** on any `leetcode.com` problem. When judged **`Accepted`**, a bottom-right toast confirms **Synced to GitHub ↗** with a direct link to the committed file.
* **On-demand / Manual:** Open any past submission page (`/problems/<slug>/submissions/<id>/`) and click the floating **Sync Submission to GitHub** pill in the bottom-right.
* **Catch-up Check:** Runs automatically in the background (default every **30 minutes**), or click **Check Now** in the popup anytime.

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
