import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Store } from '@ngxs/store';
import { AppConfigState } from '@coolms/core-angular';
import { ToastService } from '@coolms/ui-angular';
import { firstValueFrom } from 'rxjs';

import { downloadRefusal } from './download-refusal';

/**
 * The VFS path a file URL names, when it is a VFS file endpoint addressed by `?path=`
 * (e.g. `/api/v1/vfs/files/preview?path=/docs/a.docx`); null for any other URL (an address by id, a
 * signed URL, a public path), which is linked to as it is.
 */
export function vfsPathOfUrl(url: string | null | undefined): string | null {
    if (typeof url !== 'string' || url === '') return null;
    let parsed: URL;
    try {
        parsed = new URL(url, 'http://local.invalid');
    } catch {
        return null;
    }
    if (!parsed.pathname.includes('/vfs/files')) return null;
    const path = parsed.searchParams.get('path');

    return path !== null && path !== '' ? path : null;
}

/**
 * Downloads a VFS file the way a browser can: a link carries no token, so the file is not linked to
 * directly. The signed link is asked for with the token (`GET /vfs/files/download-link?path=`), and
 * the browser goes to the URL it answers, which serves the file as an attachment. A refusal says which
 * case it is in an error toast ({@link downloadRefusal}).
 */
@Injectable({ providedIn: 'root' })
export class FileDownloadService {
    private readonly http = inject(HttpClient);
    private readonly store = inject(Store);
    private readonly toast = inject(ToastService);

    private get apiBase(): string {
        return this.store.selectSnapshot(AppConfigState.manifest)?.apiBase ?? '/api/v1';
    }

    /** Asks for the file's download link and goes to it; true when the browser was sent there. */
    async download(path: string, filename?: string | null): Promise<boolean> {
        try {
            const answer = await firstValueFrom(this.http.get<{ url?: string }>(
                `${this.apiBase}/vfs/files/download-link`,
                { params: { path } },
            ));
            if (typeof answer?.url !== 'string' || answer.url === '') throw new Error('No download link');
            this.open(answer.url);

            return true;
        } catch (err: unknown) {
            this.toast.error(downloadRefusal(err), filename || undefined);

            return false;
        }
    }

    /** Sends the browser to a download URL through a temporary anchor; the page stays where it is. */
    open(url: string): void {
        const a = document.createElement('a');
        a.href = url;
        // Saved, never navigated to: an answer that is not an attachment (an error, an expired link) leaves the page
        // as it is. The server's Content-Disposition name still wins.
        a.download = '';
        a.rel = 'noopener';
        a.style.display = 'none';
        document.body.appendChild(a);
        a.click();
        a.remove();
    }
}
