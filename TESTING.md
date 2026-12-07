# Design review and verification

The static production build, TypeScript check and all 12 Playwright checks passed on Windows with Node.js 24 and Microsoft Edge. The production site was tested under `/visual-archive/` with GitHub Pages-style canonical URLs. The archive manager’s Git test used a local bare repository. The site remains unpublished.

| Area | Verified |
| --- | --- |
| Exhibition | White background, minimal navigation, full photograph with its embedded border, and individual album and archive routes |
| Photography types | Side index, active category on scroll, direct category URLs, original album membership, and a compact top row on mobile |
| Desktop scroll | Pinned viewport, partially visible outgoing and incoming photographs, reversal on upward scroll, live counter, and handoff to the next collection |
| Touch | A native horizontal swipe on an emulated iPhone 14 moves the rail and syncs back to vertical scrolling after momentum settles |
| Accessibility | Keyboard focus and arrow navigation, a vertical sequence with reduced motion, and direct photo links with JavaScript disabled |
| Fullscreen viewer | White background, complete photograph, landscape and portrait ratios, Escape and focus restoration, keyboard navigation, Info, zoom, swipe and pinch |
| Responsive layouts | iPhone 14 portrait and landscape, Pixel 7, and iPad Mini emulation. Verified navigation, viewer interactions and horizontal overflow |
| Content and management | Folder discovery, order, cover choice, empty albums, image optimization, local imports, preview and reviewed Git changes |

The gesture checks use browser emulation. Physical devices, Safari/WebKit, and a live GitHub Pages deployment were outside this verification run.

## Screenshots

| View | Desktop | Mobile |
| --- | --- | --- |
| Opening photograph | [Desktop](design-review/desktop-home.png) | [Mobile](design-review/mobile-home.png) |
| Mid-scroll | [Desktop](design-review/desktop-exhibition-motion.png) | [Mobile](design-review/mobile-exhibition-motion.png) |
| Fullscreen viewer | [Desktop](design-review/desktop-viewer.png) | [Mobile](design-review/mobile-viewer.png) |
| Index | [Desktop](design-review/desktop-index.png) | [Mobile](design-review/mobile-index.png) |
