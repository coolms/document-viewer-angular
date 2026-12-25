import { HttpClient } from '@angular/common/http';
import { CmsLoaderComponent } from '@coolms/core-angular';
import {
    ChangeDetectionStrategy,
    Component,
    ElementRef,
    computed,
    effect,
    inject,
    input,
    output,
    signal,
    viewChild,
} from '@angular/core';
import { firstValueFrom, Subject, takeUntil } from 'rxjs';

import { ViewerLoaderService } from './viewer-loader.service';
import { ZoomPanDirective } from './zoom-pan.directive';
import { FileDownloadService, vfsPathOfUrl } from './file-download.service';
import { drawWordFile } from './word-file';

/**
 * In-browser DOCX preview. Fetches the file as a Blob via HttpClient
 * (so the auth interceptor attaches the Bearer token + handles
 * refresh-on-401), hands it to `docx-preview` for client-side
 * rendering inside a scrollable container.
 *
 * The viewer federation added the `profile` input for parity with the PDF
 * viewer. The docx-preview library has limited UI controls, so the
 * profile only drives the toolbar's visibility today; consumers can
 * pick `compact` / `preview` to hide the download / print row when
 * the surrounding surface owns those actions.
 */
export interface DocxProfileConfig {
    readonly toolbar?: {
        readonly show?: boolean;
        readonly buttons?: ReadonlyArray<string>;
    };
}

/** The margin kept each side of the widest page at fit-to-width, in CSS pixels at scale 1. */
const PAGE_MARGIN = 16;

@Component({
    selector: 'cms-docx-viewer',
    standalone: true,
    imports: [CmsLoaderComponent, ZoomPanDirective],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @if (showToolbar() && hasButton('print')) {
            <div class="cms-docx-viewer__toolbar">
                <button type="button" class="cms-btn cms-btn-sm" (click)="print()">
                    <i class="bi bi-printer"></i> Print
                </button>
            </div>
        }
        @if (partly()) {
            <div class="cms-docx-viewer__partly" role="status">A part of this file is not shown.</div>
        }
        <div class="cms-docx-viewer" [class.cms-docx-viewer--loading]="loading()"
             cmsZoomPan [cmsZoomPanContent]="container" [cmsZoomPanMeasure]="pageColumn">
            @if (loading()) {
                <div class="cms-docx-viewer__loader">
                    <cms-loader [inline]="true" />
                    <span>Loading preview…</span>
                </div>
            }
            @if (error()) {
                <div class="cms-docx-viewer__error" role="alert">
                    <strong>Failed to load preview</strong>
                    <p>{{ error() }}</p>
                    @if (downloadPath(); as path) {
                        <button type="button" class="cms-btn cms-btn-ghost" (click)="download(path)">
                            Download instead
                        </button>
                    } @else {
                        <a [href]="url()" download class="cms-btn cms-btn-ghost">
                            Download instead
                        </a>
                    }
                </div>
            }
            <div #container class="cms-docx-viewer__container" [hidden]="loading() || !!error()"></div>
        </div>
    `,
    styles: [`
        :host {
            display: flex;
            flex-direction: column;
            width: 100%;
            min-width: 0;
            min-height: 0;
        }
        .cms-docx-viewer__toolbar {
            display: flex;
            gap: 8px;
            padding: 6px var(--cms-content-padding);
            border-bottom: 1px solid var(--cms-border);
        }
        .cms-docx-viewer__partly {
            padding: 6px var(--cms-content-padding);
            border-bottom: 1px solid var(--cms-border);
            color: var(--cms-text-muted);
        }
        .cms-docx-viewer {
            width: 100%;
            max-height: var(--cms-viewer-max-height, 80vh);
            overflow: auto;
            background: var(--cms-surface);
            border: 1px solid var(--cms-border);
            border-radius: var(--cms-radius);
            flex: 1;
        }
        /*
         * When mounted inside the viewer modal, the parent flex chain
         * gives the host a definite height. The 80vh cap was what
         * created the empty band below the last page in fullscreen
         * (modal 100vh − viewer 80vh = 20vh of empty body). Lifting
         * the cap AND pinning the host's height to 100% so the inner
         * .cms-docx-viewer can fill it with overflow:auto handling
         * the scroll inside the unbounded flex area.
         */
        :host-context(.cms-viewer-modal) {
            height: 100%;
            min-height: 0;
        }
        :host-context(.cms-viewer-modal) .cms-docx-viewer {
            max-height: none;
            border: none;
            border-radius: 0;
        }
        .cms-docx-viewer__loader,
        .cms-docx-viewer__error {
            padding: var(--cms-content-padding);
            text-align: center;
            display: flex;
            flex-direction: column;
            align-items: center;
            gap: 8px;
            color: var(--cms-text-muted);
        }
        .cms-docx-viewer__error {
            color: var(--cms-danger-text);
        }
        /*
         * One even ground behind every page, the same margin on all four sides. The library draws a frame of its own
         * around the pages (gray, 30px, as wide as the box): a page wider than the box stood out of it, and the rest
         * of it showed as a band above the first page. The frame is as wide as the pages here, and has no colour.
         */
        .cms-docx-viewer, .cms-docx-viewer__container { background: var(--cms-desk, #e4e6ea); }
        /* What a file places at a fixed or absolute position stands in this box, and is cut at its edge. */
        .cms-docx-viewer__container { width: max-content; min-width: 100%; box-sizing: border-box; contain: paint; }
        :host ::ng-deep .cms-docx-viewer__container > .cms-docx-content-wrapper {
            display: flex;
            flex-direction: column;
            align-items: center;
            gap: 16px;
            padding: 16px;
            background: none;
        }
        :host ::ng-deep .cms-docx-viewer__container > .cms-docx-content-wrapper > section.cms-docx-content { margin: 0; }
    `],
})
export class DocxViewerComponent {
    readonly url = input.required<string>();
    readonly profile = input<DocxProfileConfig>({});

    readonly loaded = output<void>();
    readonly errorEvent = output<Error>();

    protected readonly loading = signal(true);
    protected readonly error = signal<string | null>(null);
    /** Something that stands inside the file is not drawn. */
    protected readonly partly = signal(false);
    protected readonly container = viewChild<ElementRef<HTMLDivElement>>('container');
    /** Pinch, pan and double tap on the pages only; opened at fit-to-width once a document is drawn. */
    private readonly zoom = viewChild(ZoomPanDirective);

    /** The pages' own size at scale 1: the widest page and a margin each side, not the box they are centred in. */
    protected readonly pageColumn = (content: HTMLElement): { width: number; height: number } => {
        const pages = Array.from(content.querySelectorAll<HTMLElement>('section'));
        const widest = pages.reduce((w, page) => Math.max(w, page.offsetWidth), 0);
        return { width: widest > 0 ? widest + 2 * PAGE_MARGIN : content.scrollWidth, height: content.scrollHeight };
    };

    protected readonly showToolbar = computed<boolean>(() => this.profile().toolbar?.show ?? false);

    private readonly loader = inject(ViewerLoaderService);
    private readonly http = inject(HttpClient);
    private readonly downloads = inject(FileDownloadService);
    private cancel$ = new Subject<void>();

    /**
     * The VFS path "Download instead" asks a signed link for, when `url` is a VFS file URL addressed by
     * `?path=` (a browser cannot open that URL without the token); null links to `url` as before.
     */
    protected readonly downloadPath = computed<string | null>(() => vfsPathOfUrl(this.url()));

    protected download(path: string): void {
        void this.downloads.download(path, path.slice(path.lastIndexOf('/') + 1));
    }

    constructor() {
        effect((onCleanup) => {
            const url = this.url();
            const containerEl = this.container()?.nativeElement;
            if (!url || !containerEl) {
                return;
            }

            // Cancel any previous in-flight fetch; takeUntil(cancel$)
            // tears down the HttpClient subscription so the auth
            // interceptor + retry chain unwinds cleanly.
            this.cancel$.next();
            const localCancel$ = this.cancel$;
            onCleanup(() => localCancel$.next());

            this.render(url, containerEl);
        });
    }

    protected hasButton(key: string): boolean {
        return this.profile().toolbar?.buttons?.includes(key) ?? false;
    }

    protected print(): void {
        // docx-preview renders into the in-document container, so the
        // browser's native print dialog includes it (subject to
        // print-CSS surrounding it). A future enhancement could open
        // a print iframe with the rendered DOM in isolation.
        window.print();
    }

    private async render(url: string, container: HTMLDivElement): Promise<void> {
        this.loading.set(true);
        this.error.set(null);
        this.partly.set(false);
        container.innerHTML = '';

        try {
            const docxPreview = await this.loader.loadDocxPreview();
            // Route through HttpClient so authInterceptor attaches the
            // Bearer token and handles 401 -> refresh transparently.
            const blob = await firstValueFrom(
                this.http
                    .get(url, { responseType: 'blob' })
                    .pipe(takeUntil(this.cancel$)),
            );
            this.partly.set(!await drawWordFile(docxPreview, blob, container));
            this.loading.set(false);
            // Drawn: measured and opened at fit-to-width, after the page is shown and laid out.
            requestAnimationFrame(() => this.zoom()?.refresh());
            this.loaded.emit();
        } catch (err) {
            // takeUntil(cancel$) completes the Observable without a
            // value; firstValueFrom rejects with EmptyError. Treat that
            // as "superseded" rather than an error to display.
            if (err instanceof Error && err.name === 'EmptyError') {
                return;
            }
            const message = err instanceof Error ? err.message : 'Unknown error';
            this.error.set(message);
            this.loading.set(false);
            this.errorEvent.emit(err instanceof Error ? err : new Error(message));
        }
    }
}
