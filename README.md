# Popup & Ad Blocker

A Manifest V3 Chrome extension that blocks ads, trackers, ad popups and click-hijacking overlays. It has no server and collects nothing.

## Install

1. Download the zip from the [latest release](https://github.com/odoluca/popup-ad-blocker/releases/latest) and extract it to a folder you will keep.
2. Open `chrome://extensions` and turn on **Developer mode** (top right).
3. Click **Load unpacked** and choose the extracted folder.
4. Reload any tabs that were already open.

The toolbar button has a switch for all sites and one for the current site.

## Strict mode

For sites that keep opening ads. Turn on **Strict mode** in the toolbar popup, and that site can no longer open other sites in new windows or replace its own page with one. Ordinary links that open in the same tab still work. To open a link to another site in a new tab, right-click it and choose **Open link in new tab**. Logins that use a separate window may not work.

## Hide a box yourself

Click the toolbar button, then **Hide a box on this page**. Click the box, adjust with **Bigger** or **Smaller**, then click **Hide**. It stays hidden on that site. To bring it back, open the toolbar popup and click **Show** next to it.

## How it works

| Part | File |
| --- | --- |
| Blocks ad and tracker requests | `generated/rules.json` |
| Hides leftover ad boxes, closes ad tabs | `src/background.js`, using `generated/cosmetic.json`, `generic.css` and `popups.json` |
| Stops popups and click hijacking inside the page | `src/popup-guard.js` |
| Lets you pick a box to hide | `src/picker.js` |
| Tells the guard when a site is paused, reports popups | `src/bridge.js` |

A click may open one window on another site, and only if it lands on something clickable. Clicking a real link cannot also open an unrelated site. Embedded frames from another site, such as video players, cannot open other sites at all unless you click a real link.

## Update the filters

The filters are a snapshot and do not update themselves. Every few weeks, run:

    node tools/build-rules.mjs

Then click the reload icon on the extension's card in `chrome://extensions`.

To block something the lists miss, add it to `tools/extra-filters.txt` first. It uses the same filter syntax as EasyList.

## Test

    node test/run.mjs

This runs Chrome with temporary profiles against local pages, one per test group, at the same time. Add a group name (`page`, `embed`, `controls`, `picker`, `adlinks`, `strict` or `reload`) to run just one.

## Release

1. Update the filters and raise `version` in `manifest.json`.
2. Run the tests, then `node tools/package.mjs`.
3. Upload the zip from `dist/` in the [developer dashboard](https://chrome.google.com/webstore/devconsole). The listing text is in `STORE.md` and the screenshots are in `store/`.

## Limits

- Video ads served from the same place as the video, such as YouTube's, are not reliably blocked.
- Cookie banners and newsletter prompts are left alone.
- If a site misbehaves, turn it off for that site from the toolbar button.

## Licence note

The files in `generated/` are derived from [EasyList and EasyPrivacy](https://easylist.to/), which are dual licensed under GPLv3 and CC BY-SA 3.0. Keep that attribution if you publish the extension.
