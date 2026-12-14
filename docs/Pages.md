# Wallapp Web operations

Bookmark **https://fabram27.github.io/WALLAPP/** including the trailing slash. The public repository uses GitHub Pages with **Settings → Pages → Source → GitHub Actions** and enforced HTTPS. The project uses GitHub's default domain and standard hosted Linux runners for a public repository. No paid service, custom domain, server, login or API key is required. GitHub usage limits still apply. Renaming the owner or repository can change the URL.

## What runs where

| Component | Responsibility |
| --- | --- |
| [GitHub repository](https://github.com/FABRAM27/WALLAPP) | Reviewed source, history, tests and the existing Windows distribution. Production follows `main`. |
| [GitHub Actions](https://github.com/FABRAM27/WALLAPP/actions/workflows/pages.yml) | Validate, stage, publish, and check the public URL. Only a deployment job receives Pages write and OIDC permissions. |
| GitHub Pages | Deliver static application files over HTTPS at the project path. GitHub receives normal web requests, including network metadata such as IP addresses. |
| Browser | Run the UI, local calculations, import and export. Navigation is in memory, with no server routing. |
| IndexedDB | Store preferences, financial records and local recovery data under database `Wallapp`, store `ledger`, key `active`. This release retains database version 2 and ledger schema 3. |
| Service worker and Cache Storage | Keep a verified copy of the app files for offline starts. Never store the ledger or exported files in the app cache. |

The offline app needs a current browser with JavaScript, modules, IndexedDB, Web Crypto, service workers, Cache Storage and native dialogs. Installation is optional and browser-dependent. On compatible Android browsers use **Install app**. On iOS use **Share → Add to Home Screen**. Open the installed app online once and check the ledger before using it offline. Installed apps may have separate storage on some platforms.

### Protecting and transferring a ledger

Use a regular profile on a trusted device. Web storage belongs to a browser, profile and origin. The Windows launcher's loopback address, a development server, another profile and another device do not share this ledger. Conversely, **all projects on fabram27.github.io share an origin**. The worker only handles the project directory, but paths cannot isolate IndexedDB. Trust every project and publisher on that origin before using sensitive data. The app does not encrypt the local ledger or backups. A shared profile, untrusted extension or compromised publication can expose records. GitHub Pages is public. Never put financial details in a URL, issue, repository, workflow log or test fixture.

1. In **Data & Settings**, choose **Export full backup** and verify the JSON file was saved. Store it privately outside the checkout. CSV is for reporting only.
2. Move the backup privately to the target device. If the destination already has records, export those separately before proceeding.
3. Choose **Restore backup → Inspect backup**. Review the counts and same-date totals before choosing **Replace this ledger**. Restore validates the digest, schema, counts and control totals. It accepts schema 1, 2 and 3 and upgrades older ledgers locally. The checksum detects damage but cannot authenticate an untrusted file.
4. Check balances and recent movements. There is no synchronization or automatic backup. Browsers may evict storage. Clearing site data, uninstalling a browser or losing the device can destroy the only copy.

The HTTPS build restricts resource loads to the same origin, disables ordinary form submissions and suppresses referrers. Its production artifact contains only the files listed in [the builder](../scripts/build_pages.py). Local data, test profiles, credentials, source history, the ZIP, and development dependencies do not belong in that list. The ignore file is a convenience. Always review the staged diff for sensitive material.

## Running and updating

The sidebar shows the web version from [web/VERSION](../web/VERSION). Expand it for the first 12 characters of the Git commit, the deployment build date and time in UTC, and **Check for updates**. The recorded time is generated during staging. The precise publication time is in the GitHub deployment history. Use semantic versions for releases and the commit to distinguish builds. The Windows launcher version is independent.

On the first visit, wait for **Offline ready**. The worker downloads the static allowlist and verifies every SHA-256 digest before installing. Entry scripts and styles also use subresource integrity. Relative links and stamped module requests work under `/WALLAPP/`. An updated worker uses a new cache. A failed download leaves the previous worker active. No forced reload or forced activation interrupts a draft. Updates are checked on launch, reconnection, periodically while visible, when returning after an hour and on request. When **Update ready** appears, save your work, close **all** tabs and installed windows for Wallapp, then reopen. Activation removes only old Wallapp caches for this scope. It never resets IndexedDB.

If installation fails, go online, allow storage, check free space and try the update check again. If the shell is incomplete, close all windows and reopen online. A partially evicted cache may need a fresh download. Use a **separate** clean profile to diagnose public availability without sacrificing the original ledger. Do not delete site data. If the app opens with a blank ledger, check the exact URL, device and profile before importing anything.

## Development and deployment

Work on a topic branch for significant changes. Check the effects on calculations, schema, backup compatibility, browser UI, offline upgrades and the Windows package. Keep web distribution in `web/` and `scripts/`. The app uses the existing ES modules in `app/`. Business logic has no GitHub dependency. A future Android implementation can reuse the engines and models while replacing the browser storage, UI or distribution adapters.

Run from the repository root with Node 24, npm, Python 3 and current Chromium. Set `WALLAPP_TEST_BROWSER` to your browser executable if it differs from `/usr/bin/chromium`. The following Bash commands use a fresh directory.

```bash
set -e
npm ci --prefix tests --ignore-scripts --no-audit --no-fund
node --test tests/*.test.mjs
python3 tests/pages_build.py -v
root=$(mktemp -d)
export WALLAPP_PAGES_DIR="$root/WALLAPP"
export WALLAPP_PAGES_SHA=$(git rev-parse HEAD)
python3 scripts/build_pages.py --output "$WALLAPP_PAGES_DIR" --build "$WALLAPP_PAGES_SHA"
node tests/pages-browser.cjs
python3 -m http.server 48730 --bind 127.0.0.1 --directory "$root"
```

For local inspection open the test server at `/WALLAPP/`. Use a disposable profile. A dirty checkout still carries HEAD's label, so publish only clean commits through Actions. The Python builder rejects an existing output directory. It needs no third-party Python packages. Playwright is a test-only dependency.

1. Review and commit validated changes. Open a pull request into `main` for isolated development. Pull requests run validation without deployment.
2. Integration into `main` triggers [the workflow](../.github/workflows/pages.yml). **Run workflow** on the current `main` can repeat a release. The build checks financial logic, the allowlist, syntax, local paths, manifest and icons. Chromium exercises the staged artifact under the project path, offline cold starts, synthetic transactions, backups, corrupt downloads, multi-tab updates and mobile navigation.
3. Only a successful validation uploads the Pages artifact. Deployment refuses stale commits and publishes through the `github-pages` environment. The previous deployment stays in place if validation fails.
4. The **verify** job opens the public URL in new desktop and mobile-emulated browser contexts, checks the expected Git SHA, waits for offline readiness and reloads offline. Verify the workflow result and the URL before reporting success. To repeat externally, run `node tests/pages-live.cjs <full-deployed-commit-sha>` with the same test dependencies.
5. Report the commit, version, checks, deployment status and limitations. Emulation cannot certify every physical browser.

### Failures and recovery

- **No run or no site** — check the push landed on `main`, Actions are enabled, the workflow exists on GitHub, and Pages uses GitHub Actions. Check environment protection rules, allowed actions and the Pages write and OIDC grants if deployment is denied.
- **Validation fails** — inspect the first failing step in the Actions log. Reproduce the commands above. New assets require a deliberate allowlist change and relative references. Fix in source and commit again.
- **Verification fails after deployment** — publication may already have occurred. Check the reported commit against the sidebar, Pages deployment history, TLS and CDN propagation. Rerun the failed check if transient. A post-publication failure does not roll the site back automatically.
- **Rollback** — export a full backup first. Identify the last green verified SHA. Confirm the earlier code supports the current database and ledger schemas and can read newly created records. Test on synthetic data. Revert the faulty commits on a branch with `git revert`, keeping the Pages workflow and delivery files intact. Validate and integrate the revert into `main` as a new build. Check the live version, then close and reopen after **Update ready**. Never force-push, downgrade a ledger in place or assume a code rollback restores transactions. For incompatible schemas ship a forward fix with a tested migration.
