# A. Yang — Visual Archive

A. Yang’s portfolio is a white photography exhibition. Scrolling advances through one centered photograph at a time within each collection. Albums have their own pages, and each photograph opens in a fullscreen viewer. Astro and Vite build and optimize the static archive. The local manager writes to the content folders.

## Run locally

Install Node.js 24 LTS and Git, then run these commands from this folder.

```sh
npm ci
npm run dev
```

Open the loopback address printed by Astro. Restart the dev server after adding files or changing metadata so the content is rediscovered. To review the production build, run `npm run build` followed by `npm run preview`.

Start the archive manager in another terminal.

```sh
npm run manage
```

Open the printed loopback address (normally `http://127.0.0.1:4318`). To avoid a port conflict, set the `MANAGER_PORT` environment variable before running it. The manager listens only on IPv4 loopback. Git authentication uses your local Git setup.

## Add photographs without writing code

```text
content/
  archive/                 Standalone photographs
  albums/
    in-transit/
      01.jpg               Gallery frame
      02.jpg               Gallery frame
      cover.jpg            Optional dedicated cover
      album.json           Optional album metadata and captions
  featured/                Optional selected frames after the album rolls
  site.json                Site name, biography, contact, socials and photo captions
```

1. Drag photographs into `archive/` to add them to the contact sheet. Put a folder of photographs inside `albums/` to create an album and its own URL. Use lowercase hyphenated folder names for readable URLs. Only direct child images of those folders are indexed.
2. Use numbered filenames for the intended sequence. Numbers sort naturally, so 2 comes before 10. A dedicated `cover.jpg` opens the individual album and stays separate from the ordered photographs. Without one, the first photograph becomes the default cover. Choosing a cover in the manager leaves the sequence and original files intact.
3. Put individual photographs into `featured/` to include them in the homepage exhibition without creating an album. The homepage also includes the standalone archive and shows byte-identical copies only once.
4. Edit the date, location and optional writing in an album’s `album.json` or in the local manager. An album appears as soon as its folder contains photographs. Add a date or location only when you want it displayed.

The manager provides individual file and folder pickers alongside drag and drop. Use the album folder picker to import a folder of photographs. Reorder album or featured photographs by dragging their rows or using the move buttons. File collisions are reported and each successfully imported file stays in place. Removing a photograph through the manager moves it into the ignored `.removed-photos/` recovery folder. Use **Build preview** to open the currently selected album in the real Astro layout.

### Optional album metadata

```json
{
  "title": "In Transit",
  "date": "2026",
  "location": "Washington, DC",
  "description": "Windows and platforms after dark.",
  "cover": "02.jpg",
  "order": 1,
  "sequence": ["02.jpg", "01.jpg"],
  "photographs": {
    "02.jpg": {
      "title": "Last train",
      "alt": "An amber-lit train passes a dark platform",
      "caption": "The last departure of the night.",
      "date": "December 2026",
      "location": "Washington, DC"
    }
  }
}
```

The title defaults to a readable form of the folder name. Albums with a numeric `order` come first in ascending order, followed by the remaining folders in natural order. Photographs outside the optional sequence are appended in natural order. Captions appear in the viewer’s Info panel. The gallery and viewer display the complete photograph, including any borders embedded in the export. To keep an empty album in Git, add an empty file named `.gitkeep`. The manager does this automatically.

### Site settings

Edit the plain-text `content/site.json` file in a text editor. The keys `name`, `archiveTitle`, `description`, and `biography` are strings. Add your public email in `contactEmail` and links to `socials` in the form `{"label":"Instagram","url":"https://www.instagram.com/your-handle/"}`. The shipped bio uses a short fallback and contact links appear after you fill them in. Use `archiveNotes` and `featuredNotes` keyed by filename for optional captions, image descriptions, dates and locations. Write descriptive `alt` text for the photographs you publish. Example imagery uses a `placeholder` flag to show a visible label.

### Browsing and presentation

The homepage groups photographs by type, with a side index on desktop and a compact row on mobile. Select a type to open its photographs. Scroll on desktop or swipe left and right on touch devices to move through the collection. The last photograph stays in view at the end. Tab to the displayed photograph and use the arrow keys to browse. **Index** links to the original albums and the standalone archive. Reduced-motion visitors and visitors with JavaScript disabled get a vertical sequence and direct links to the photographs.

Set `category` on a photograph’s metadata to choose its primary type, for example `"category": "Architecture"`. An album can supply a default `category` for its photographs. Standalone photographs use `archiveNotes`, and selected photographs use `featuredNotes` in `site.json`. Use `categoryOrder` in `site.json` to arrange the type index. Empty types stay out of the index, and uncategorized work appears under **Other work**. The type index never changes the order or membership of the albums themselves.

The previous Three.js portfolio is preserved on the local branch `codex/subway-3d`. Switch to that branch and run `npm ci` before building its older dependency set.

## Publish only after approving the site and photographs

**Keep private photographs and sensitive originals out of the repository. GitHub Free Pages uses a public repository, where source photos and their metadata are visible in Git history.** Keep your original working archive elsewhere and put publication-safe exports in `content/`. Stripping metadata from website derivatives does not remove metadata from files committed to Git.

1. This folder is the root of the portfolio’s local Git repository. After approving the design, photographs and local history for publication, create an empty public GitHub repository and connect it as `origin`.
2. Choose **Settings → Pages → Build and deployment → GitHub Actions**, then push the reviewed publishing branch. To publish the local `main` branch, use `git push -u origin main`. If Pages was configured after the first push, run the workflow from the Actions tab.
3. The workflow runs on pushes to `main` in the public repository. It reads the origin and repository subpath from GitHub Pages settings, checks the photo metadata and dimensions, and uploads only the Astro `dist/` output. Use the HTTPS URL reported by GitHub Pages.
4. For future photo changes, open the manager on the publishing branch with a clean Git index and its upstream branch configured. **Review publication** shows the destination, changed files and available metadata diffs. Confirm the files and click **Commit and push** when ready. This path handles `content/` changes. Review and commit site source changes separately using Git. If the push fails after a commit, resolve the Git connection and open a fresh review to retry.

[Astro Pages guide](https://docs.astro.build/en/guides/deploy/github/) · [GitHub Pages custom workflow documentation](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages)

## Images and limitations

- Save production copies with a longest side of 2,400 pixels or less and camera and editing metadata disabled. Keep the larger originals outside the portfolio checkout. The local manager checks those conditions when preparing a publication review. For direct Git changes, run `npm run build` and `npm run check:photos` before committing.
- The build reads JPEG, PNG, WebP and AVIF stills and warns about corrupt or unsupported files. It applies the embedded display orientation, preserves the entire frame, and never modifies source files. The public WebP variants use several responsive sizes. Identical source bytes share one set of generated images.
- Public images are converted to tagged sRGB with EXIF, GPS, IPTC and XMP removed. Wide-gamut colors outside sRGB can shift or clip. The viewer shows only file dimensions and captions entered in content settings. It uses the largest web variant, so zoom is for viewing detail within that version.
- The manager imports direct child photographs and an optional `album.json` from a folder. The browser folder picker depends on directory-upload support. A folder import reports individual file errors and leaves successfully imported files in place. Run one manager and avoid changing the same files externally during an import, preview build, or publish.
- The manager's write endpoints require its same-origin loopback page and an in-memory token. The workflow deploys only static output. No manager code, original files, credentials, or write endpoints are included in the deployment artifact.
- The interface uses a system sans-serif stack and adds no filters or cropping to the photograph exports.

## Tests and review artifacts

```sh
npx playwright install chromium
npm test
```

On Windows, set `PLAYWRIGHT_CHANNEL=msedge` to use installed Microsoft Edge instead. Set `DESIGN_SCREENSHOTS=1` to refresh design screenshots, or set `ARCHIVE_TEST_PORT` if the default test port 4332 is in use. The suite builds the static site at a repository subpath and runs isolated filesystem manager checks without a live GitHub push. See [TESTING.md](TESTING.md) for the verified results and screenshot links.
