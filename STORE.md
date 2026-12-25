# Chrome Web Store listing

Text to paste into the developer dashboard.

**Category:** Privacy & Security

**Single purpose:** Blocks ads, trackers and unwanted popups on web pages.

**Description:**

Blocks ads, trackers and the popups that other pages open behind your back.

- Blocks ads and trackers using the EasyList and EasyPrivacy filters
- Stops popups, popunders and invisible overlays that hijack your clicks
- Hide any box on a page, and it stays hidden
- Strict mode for sites that keep opening ads
- Turn blocking off for any site with one click

Nothing leaves your browser: no account, no analytics, no data collection.

Filters by The EasyList authors (easylist.to), used under GPLv3 / CC BY-SA 3.0. This extension is not affiliated with EasyList.

**Permission reasons:**

| Permission | Reason |
| --- | --- |
| `declarativeNetRequest` | Blocks requests to ad and tracker addresses. |
| Host access to all sites | Ads and popups appear on any site, so blocking and hiding must work on all of them. |
| `scripting` | Hides ad boxes, and starts the box picker when the user asks for it. |
| `webNavigation` | Detects new tabs opened by a page, so ad tabs can be closed. |
| `storage` | Saves the user's settings and hidden boxes on their device. |
| `activeTab` | Shows how many ads were blocked on the current tab. |

**Remote code:** No. All code and filters are included in the package.

**Data use:** Collects no user data.

**Privacy policy:** https://odoluca.github.io/popup-ad-blocker/

**Screenshots:** the three PNG files in `store/`.
