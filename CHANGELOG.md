# Changelog

All notable changes to `@coolms/document-viewer-angular` are recorded here.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

This file starts at the version named below, which is what the registry
currently serves. Earlier alphas are deliberately not reconstructed: entries are written
in the same commit as the work they describe, and inventing the ones that
predate this file would be a worse record than not having them.

## Unreleased

- **A Word file opened to view brings only its text, look and pictures into the page.** A symbol is shown by its
  character number alone, a link leads only to an `http`, `https`, `mailto` or `tel` address (any other stays as text),
  by the rule every client shares (`wholeLink`, @coolms/ui-client 0.1.0-alpha.32, now the peer), and an HTML page
  inside the file is not drawn.
- **A Word file's look stays on its own pages.** Of the styles the drawing library makes from the file, only the rules
  about its pages are kept, a value that names an address outside the file is left out, and what the file places at a
  fixed position stands inside the preview.
- **The Word preview says when it leaves something out**: a page or another document that stands inside the file is not
  drawn, and one line above the pages says that a part is not shown.
- **A Word file that names no page size is shown on a page**: A4 with an inch on each side, as the Word editor opens it. It
  was as wide as its longest paragraph: a strip for a short text, a band for a long one.
- `vfsPathOfUrl` and `DocxProfileConfig` are exported, for a host that decides itself how a Word file is shown.
- **One even ground behind a Word file's pages**, with the same margin around each: the drawing library's own gray frame,
  as wide as the box, showed as a band above a page wider than it.

- **A Word document opened to view keeps its zoom**: in a dialog, whose boxes grow with what they hold, each fit widened
  the box and the wider box made the next fit larger, without end. The box's width no longer follows its content, a
  change of a few pixels is not a resize, and fit-to-width stops at five times the page's own size.

- **Pinch, pan and double tap on the content only** (`cmsZoomPan`, on the Word viewer's pages): the zoom is
  @coolms/ui-client's (0.1.0-alpha.21, now the peer); a touch pinch scales about the fingers, a double tap toggles
  fit-to-width and a zoom at the tap, Ctrl with the wheel (a trackpad pinch) zooms on a desktop. The header and bars
  never move and the page's own zoom is left alone; the box keeps its own scroll for a finger, the wheel, the
  scrollbars and the keys. A mouse's double click stays the dialog's (full screen). The pages open at fit-to-width.

### Added

- **The media player.** `<cms-media-player>` plays a video or an audio file from a URL the server signs for it: it
  asks the server how the file may be shown and for the URL, loads the Video.js player of that kind on first use (never
  with the app), asks again a minute before the URL expires and once after a media error, and resumes where it was. A
  file the server says is a file, one the browser cannot play, or one whose URL keeps failing is shown by its name
  with a Download. Audio is the compact one-row player; video is at most 320px wide when `inline`. The renewal and
  resume rules come from the playback core of `@coolms/ui-client`.
- **The media viewer.** `<cms-media-viewer>`, for the viewer host to mount for the types the Player module's viewer
  definition lists (component `app-media-player`): it plays the file at its URL's `?path=` through
  `GET /vfs/files/play?path=`. Profile options: `controls` (default true) and `toolbar.buttons` (`download`).
- Dependencies: `@videojs/html` 10.7.0, exact, with `@svta/cml-utils` held at 1.8.0 by an override; peer
  `@coolms/ui-client` ^0.1.0-alpha.6.

## 2.0.0-alpha.3 - 2026-10-22

### Changed

- **Breaking: `engines.node` names exactly the Node lines CI runs.** It moves from
  `^22.22.3 || ^24.15.0 || >=26` to `^22.22.3 || ^24.15.0 || ^26.0.0`: Node 27
  and later are not declared until CI runs them. Within each line the floor is
  the highest one any package in the lockfile declares. CI checks both, from
  the matrix and the lockfile. The published code does not change.

### Added

- Declares `bugs` so a page imported from this package, and the catalogue,
  know where a correction is filed. The registry filled the gap from GitHub when
  the manifest was silent; the declared field is the one that holds on any
  registry.

## 2.0.0-alpha.2 - 2026-09-03

**A pre-release, carrying no compatibility promise.** Published under the
`alpha` dist-tag.

The in-browser document viewer: a registry-backed dispatcher that reads the
server's viewer manifest and mounts the component registered for the file's
type, plus the DOCX viewer itself. A consumer dispatches through the host
rather than importing a viewer directly, which is what lets a new format
register itself without the calling code changing.

`@coolms/pdf-angular` registers into this same registry.
