# @coolms/document-viewer-angular

The CoolMS in-browser document viewer: a registry-backed dispatcher that reads
the server's viewer manifest, resolves the component registered for a MIME
type, and mounts it. The DOCX viewer ships here; PDF lives in `@coolms/pdf-angular`.

## Install

```bash
npm install @coolms/document-viewer-angular @coolms/core-angular @coolms/ui-angular
```

## Use

Consumers dispatch through the host rather than naming a viewer component:

```html
<cms-viewer-host [mimeType]="mime" [url]="url" />
```

A format package registers itself during `provideAppInitializer`, so adding a
viewer needs no edit to the surfaces that show documents - which is the point
of the registry.

```ts
import { ViewerComponentRegistry, ViewerHostComponent } from '@coolms/document-viewer-angular';
```

## The media player

A video or an audio file plays from a URL the server signs for one person and one file, which stops working after
fifteen minutes. The player asks for it, and again before it expires:

```html
<cms-media-player [ask]="ask" [name]="fileName" [inline]="true" (download)="download()" />
```

`ask` is a function answering the server's `{ shownAs, mimeType, playUrl, playUrlExpiresAt }`; the Video.js player of
that kind is loaded on first use. A file the server says is a file, one the browser cannot play, or one whose URL keeps
failing is shown by its name with a Download the host performs (`(download)`). The viewer host mounts
`<cms-media-viewer>` for the types the Player module's viewer definition lists; it asks
`GET /vfs/files/play?path=` for the file at its URL's path.

## Building it

Peers are consumed as BUILT output, never as sources: compiling a peer's
sources in would place them outside this package's `rootDir` (TS6059) and ship
a second copy of that peer to anyone installing both. Build in dependency
order:

    document-engine -> core-angular -> editor-angular -> ui-angular
                    -> document-angular, document-viewer-angular,
       image-editor-angular -> pdf-angular

## Tests

This package has no test runner of its own, so CI finds no tests in it: only typecheck, lint and build guard it here, and a check of "the same number of tests before and after" proves nothing for it. Its spec files run in the admin's Vitest suite.

## Status

A pre-release: the shape is still moving and it carries no
compatibility promise.

## Licence

MIT.
