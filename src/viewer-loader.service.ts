import { Injectable } from '@angular/core';

/**
 * Cached promise wrappers around the dynamic `import()` of the docx
 * preview library and of the Video.js player elements. ESM module -> kept lazy so the initial admin bundle
 * stays unaffected for users who never open a DOCX viewer.
 *
 * Viewer federation retired the `loadPdfJs()` helper here - the PDF viewer now
 * lives in `@coolms/pdf` and uses `ngx-extended-pdf-viewer`, which
 * registers its own worker and assets via the Angular `assets`
 * config rather than runtime `GlobalWorkerOptions` mutation.
 */
@Injectable({ providedIn: 'root' })
export class ViewerLoaderService {
    private docxPreviewPromise: Promise<typeof import('docx-preview')> | null = null;

    loadDocxPreview(): Promise<typeof import('docx-preview')> {
        this.docxPreviewPromise ??= import('docx-preview');
        return this.docxPreviewPromise;
    }

    private readonly mediaPlayers = new Map<'video' | 'audio', Promise<void>>();

    /** Defines the Video.js player and skin elements of this kind, once: loaded on first use, never with the admin. */
    loadMediaPlayer(kind: 'video' | 'audio'): Promise<void> {
        let loading = this.mediaPlayers.get(kind);
        if (loading === undefined) {
            loading = (kind === 'audio'
                ? Promise.all([import('@videojs/html/audio/player'), import('@videojs/html/audio/skin')])
                : Promise.all([import('@videojs/html/video/player'), import('@videojs/html/video/skin')])
            ).then(() => undefined);
            // A failed load is tried again the next time.
            loading.catch(() => this.mediaPlayers.delete(kind));
            this.mediaPlayers.set(kind, loading);
        }
        return loading;
    }
}
