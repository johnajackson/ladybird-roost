# Roost

Roost adds a flag to the [Ladybird](https://ladybird.org/) toolbar showing the estimated country of the website’s IP address. Click the flag to see the IP address, how quickly the page loaded, and which resources account for its size.

**[Download Roost for Ladybird (.zip)](https://github.com/johnajackson/ladybird-roost/releases/latest/download/roost.zip)** · [Release notes](https://github.com/johnajackson/ladybird-roost/releases/latest)

## Installation

1. Download [`roost.zip`](https://github.com/johnajackson/ladybird-roost/releases/latest/download/roost.zip) and leave it zipped.
2. In Ladybird, choose **Extensions → Install or update from file…**.
3. Select the ZIP file and review the requested permissions.
4. Open a website and look for the flag in the toolbar.

The current build is unsigned. Ladybird may block installation if your browser requires signed extensions.

If you’re packaging the extension from source, run `python3 package.py` to build `roost.zip`. Run `node tests/toolbar.cjs` and `node tests/updates.cjs` for offline tests.

## Automatic updates

Click the flag or globe and choose **Updates**. Roost checks GitHub for stable releases every 24 hours by default. A new version appears in the tooltip and report. You can turn these notices off or use **Check now** at any time.

Turn on **Download updates automatically** to save new ZIPs to your downloads folder. Downloads are optional. Roost checks the ZIP against GitHub’s SHA-256 checksum before saving it. Choose **Extensions → Install or update from file…** to install each downloaded version. Keep the existing extension installed to preserve settings. A checksum verifies file integrity and does not sign the extension.

For a release, match the GitHub tag to the manifest version, for example `v0.2.3`, and attach `roost.zip` to the stable release. Forks should change the update source in `background.js` before distribution.

## Using the extension

Hover over the flag to see the estimated country and resolved IP address. Click the flag or globe to open the full report, including page timings, size, resources and HTTP protocol when available.

After you open the report, hovering also shows the last measured load time and page size when available. Roost keeps this snapshot in memory for that tab until you navigate, reload or close it.

Click **Refresh** to update the report without reloading the website. Try it after scrolling through an image gallery to see how newly loaded images affect the page size.

| Indicator | Meaning |
| --- | --- |
| Country flag | The estimated country of the resolved IP address |
| Globe | The location is unavailable. You can still click to check performance. |
| ≥ | The reported size is a lower bound because some measurements may be missing. |
| — | Ladybird didn’t provide a measurement. |

The icon stays hidden on empty tabs and internal browser pages.

## Reading the performance report

| Metric | What it measures |
| --- | --- |
| Load time | Time from the start of navigation until the page’s `load` event finishes |
| Page size | Combined encoded size of the document and resources Ladybird could measure |
| Time to first byte (TTFB) | Time from the start of navigation until the first byte of the response arrives |
| First contentful paint (FCP) | Time until the browser first displays content such as text or an image |
| DOM ready | Time until the browser finishes firing `DOMContentLoaded` |

The **Resources** section groups the document, scripts, images, stylesheets, fonts, Fetch/XHR requests, and other resources by type. The colored bar shows each group’s share of the measured size. The list gives the count and available size for each group.

### Why page size can differ from network usage

The report includes cached resources when their encoded sizes are available and excludes HTTP headers. Ladybird may omit the document size, restrict measurements for third-party resources, or limit how many entries it records. The panel shows how many resources have usable size data.

Measurements cover the current top-level document. They exclude resources recorded only inside nested frames. If a single-page app changes views without loading a new document, the report can include resources from earlier views.

## How location estimates work

Roost uses [Google Public DNS](https://developers.google.com/speed/public-dns) to resolve the hostname. It looks up the first public IPv4 address through [IPWhois](https://ipwhois.io/), falling back to IPv6 when needed. Results are cached temporarily in memory.

A content delivery network (CDN), reverse proxy, or distributed hosting service can put the resolved address in a different country from the origin server. The flag may also differ from the location of the server that handled your particular request.

## Privacy and permissions

- **Tabs** lets the extension update the toolbar icon when you navigate or switch tabs.
- **Active tab** lets it read the page’s performance data locally while the popup is open.
- **Location lookups** send public website hostnames to Google Public DNS and resolved IP addresses to IPWhois. These lookups happen as you browse, even if you never open the popup.
- **Updates** use alarms for scheduled checks, local storage for preferences and release status, and downloads to save the ZIP. GitHub receives release requests without cookies, website details or page measurements. Automatic checks can be disabled.

The extension does not send URL paths, query strings, cookies, or performance measurements to either service. It includes no advertising or analytics.

## Contributing

[Report a bug](https://github.com/johnajackson/ladybird-roost/issues/new?template=bug-report.yml) · [Request a feature](https://github.com/johnajackson/ladybird-roost/issues/new?template=feature-request.yml)

You can also click the flag or globe and use the buttons at the bottom of the report. Roost opens GitHub in a new tab with the extension version filled in. It leaves website details and performance measurements out of the link. Submitted issues are public, so remove private details from screenshots.

## Credits

Country flags come from [flag-icons](https://github.com/lipis/flag-icons) under the MIT license. The extension includes the license in `FLAG-ICONS-LICENSE.txt`.

Roost is an independent project and is not affiliated with the Ladybird Browser Initiative.
