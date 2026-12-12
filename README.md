# Sovereign Drive (Google Drive edition)

A standalone, browser-only file manager for drive.google.tool.sovereignweb.site. Not affiliated with or endorsed by Google.

## Try the workflow

Serve `site/` as the root of a static site with JavaScript modules enabled. Open the demo at `/app/browse/?demo` from the home page. It uses the same file browser as the connected version and an in-memory sample Drive. It needs no credentials and makes no Google requests.

1. Load the next page of files and sort by size.
2. Choose **Try sample selection**. Open **Community garden**, then **Planting plans**, and preview **Spring.csv**.
3. Create a folder, open it and add a small test file. Search by name, download it and compare the contents.
4. Choose **Access audit**: it lists every sample item, who can open it (public, anyone with the link, outside your domain) and who has access to what. The sharing is fictional, on example domains.
5. End the demo. Opening it again restores the original samples. Downloads stay on your device.

## Connect a real Drive

The owner configures the tool's own Web client as described in `/app/setup/`. The authorised redirect must match `/app/browse/` exactly on the deployed origin. Only public configuration belongs in `site/app/config.js`. No client secret is needed.

Open `/app/connect/` and select **Connect with Google**. This app requests only `drive.file`. **All accessible** lists files the app may use across folders. **My selection** collects items you pick and files or folders created at the top level during this session. Opening a folder lists its accessible children. Other children may still need to be picked individually. Use **Open in Google** to manage sharing in Drive.

- The optional Google Picker needs the site's restricted browser API key and project number. Without them you can still create folders, upload and browse accessible files.
- Search uses Drive's name and content query for connected listings. Sample files and the session selection use a name filter. Sorting applies to loaded items. Load more for the next page.
- New items go to the named folder or the top of My Drive. The app accepts files up to 5 MB per upload. Preview is limited to 10 MB, with up to 200 KB displayed as text. The pinned API exports Google documents and presentations as PDF, spreadsheets as CSV and drawings as PNG.
- Whole Drive, read only: set `scope` in `config.js` to `https://www.googleapis.com/auth/drive.metadata.readonly` (a restricted scope, the owner's choice). Browse then opens My Drive, hides uploads, previews and the Picker, and the Access audit covers every item the account can see. No file contents are read and nothing is changed.
- The app uses the published v0.5.0 module. Tokens and selected file IDs stay in page memory. Reloading ends the session. Disconnect also asks Google to revoke access.

## Offline checks

Run with Node 22 or newer. The controller tests use a DOM double and mocked Google responses.

```sh
node --test tools/test-browser.mjs tools/test-workspace.mjs tools/test-demo-drive.mjs tools/test-audit.mjs
node tools/test-api.mjs 0.5.0
node tools/test-api-0.5.mjs
node tools/test-api-security.mjs
```
