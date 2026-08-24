# DOM Harvest Ultra

A more polished and more reliable Chrome extension for extracting AI-ready DOM.

## What was improved
- Better success/error toast directly on the page after popup copy or download
- Cleaner extraction stats: output size, reduction percentage, processing time
- Persistent settings and action counters
- Better right-click element fallback using last hovered element too
- Optional tracking-attribute stripping
- Optional DOM meta comment at top of exported HTML
- More robust attribute filtering and hidden-element detection
- Protected-page error messages improved

## Install
1. Open `chrome://extensions`
2. Enable Developer mode
3. Click **Load unpacked**
4. Select this folder

## Best workflow
- For a specific element: right-click the target first, then open the popup and choose **Right-clicked element**
- For full page: use popup or `Ctrl+Shift+E`
- If clipboard is blocked on a specific site, use **Download HTML**

## Known browser limits
- Closed shadow roots cannot be read
- Cross-origin iframe contents cannot be read
- Some protected tabs cannot be accessed


Included brand assets:
- icons/icon16.png
- icons/icon32.png
- icons/icon48.png
- icons/icon128.png
- icons/icon512.png (store/listing asset)


## Universal support upgrade
- Tries to attach the extractor again from the background worker if the page did not initialize cleanly
- Better on normal websites beyond YouTube
- Still blocked on browser-protected tabs such as chrome:// pages
