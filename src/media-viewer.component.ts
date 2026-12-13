import { HttpClient } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Store } from '@ngxs/store';
import { AppConfigState } from '@coolms/core-angular';
import type { PlaySource } from '@coolms/ui-client';
import { firstValueFrom } from 'rxjs';
import { FileDownloadService, vfsPathOfUrl } from './file-download.service';
import { MediaPlayerComponent } from './media-player.component';

/** The options a media viewer profile carries: whether the player draws its controls, and its toolbar's buttons. */
export interface MediaProfileConfig {
    readonly controls?: boolean;
    readonly toolbar?: { readonly buttons?: readonly string[] };
}

/**
 * The viewer for a video or an audio file, mounted by the viewer host for the types the Player module's viewer
 * definition lists (component `app-media-player`): it asks the server how the file at the URL's `?path=` may be shown
 * and for a URL that plays it (`GET /vfs/files/play?path=`), and plays it in {@link MediaPlayerComponent}. Profile
 * `default` (the viewer dialog) offers the player's own Download unless the host offers one; `inline` offers none.
 */
@Component({
    selector: 'cms-media-viewer',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [MediaPlayerComponent],
    template: `
        @if (path(); as filePath) {
            <cms-media-player
                [ask]="ask()"
                [name]="name()"
                [controls]="profile().controls ?? true"
                [downloadButton]="hasButton('download')"
                (download)="download(filePath)" />
        } @else {
            <p class="cms-media-viewer__none" role="status">This file cannot be played here.</p>
        }
    `,
    styles: [`
        :host { display: block; width: 100%; }
        .cms-media-viewer__none { padding: 24px; text-align: center; color: var(--cms-text-muted); }
    `],
})
export class MediaViewerComponent {
    readonly url = input.required<string>();
    readonly profile = input<MediaProfileConfig>({});

    private readonly http = inject(HttpClient);
    private readonly store = inject(Store);
    private readonly downloads = inject(FileDownloadService);

    /** The VFS path the URL names; a URL that names none (a signed or public URL) is not played. */
    protected readonly path = computed<string | null>(() => vfsPathOfUrl(this.url()));
    protected readonly name = computed(() => {
        const path = this.path() ?? '';
        return path.slice(path.lastIndexOf('/') + 1);
    });

    /** Asks the server for the file's answer: on first use and each time the player renews its URL. */
    protected readonly ask = computed<() => Promise<PlaySource>>(() => {
        const path = this.path() ?? '';
        const apiBase = this.store.selectSnapshot(AppConfigState.manifest)?.apiBase ?? '/api/v1';
        return () => firstValueFrom(this.http.get<PlaySource>(`${apiBase}/vfs/files/play`, { params: { path } }));
    });

    protected hasButton(key: string): boolean {
        return this.profile().toolbar?.buttons?.includes(key) ?? false;
    }

    protected download(path: string): void {
        void this.downloads.download(path, this.name());
    }
}
