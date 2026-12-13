import {
    ChangeDetectionStrategy,
    Component,
    CUSTOM_ELEMENTS_SCHEMA,
    DestroyRef,
    ElementRef,
    computed,
    effect,
    inject,
    input,
    output,
    signal,
    untracked,
    viewChild,
} from '@angular/core';
import {
    afterMediaError,
    createPlayback,
    gaveUp,
    plays,
    renewIn,
    renewed,
    resumeAt,
    resumed,
    type PlaybackState,
    type PlaySource,
} from '@coolms/ui-client';
import { ViewerLoaderService } from './viewer-loader.service';

/** What the player shows: the player of its kind, the file (when it does not play), or a wait while it loads. */
type MediaView = 'loading' | 'video' | 'audio' | 'file';

/**
 * A video or an audio file played from a URL the server signs for it, which stops working after a while: the player
 * asks `ask` for the server's answer ({@link PlaySource}), plays its URL in a Video.js player loaded on first use, asks
 * again a minute before the URL expires and once after a media error, and resumes where it was. The server says how
 * the file may be shown; a file it says is a file, one the browser cannot play, or one whose URL keeps failing is
 * shown by its name with a Download the host performs.
 *
 * Audio is always the compact one-row player; video fills the width, at most 320px wide when `inline`.
 */
@Component({
    selector: 'cms-media-player',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    schemas: [CUSTOM_ELEMENTS_SCHEMA],
    template: `
        @switch (view()) {
            @case ('video') {
                <video-player class="cms-media__player">
                    @if (controls()) {
                        <video-skin class="cms-media__skin cms-media__skin--video">
                            <video #media playsinline preload="metadata" [attr.aria-label]="name() || null"></video>
                        </video-skin>
                    } @else {
                        <video #media class="cms-media__skin cms-media__skin--video" playsinline preload="metadata"
                               [attr.aria-label]="name() || null"></video>
                    }
                </video-player>
            }
            @case ('audio') {
                <audio-player class="cms-media__player">
                    @if (controls()) {
                        <audio-skin class="cms-media__skin cms-media__skin--audio">
                            <audio #media preload="metadata" [attr.aria-label]="name() || null"></audio>
                        </audio-skin>
                    } @else {
                        <audio #media preload="metadata" [attr.aria-label]="name() || null"></audio>
                    }
                </audio-player>
            }
            @case ('file') {
                <div class="cms-media__file" role="group" [attr.aria-label]="name() || 'File'">
                    <i class="bi bi-file-earmark" aria-hidden="true"></i>
                    <span class="cms-media__name">{{ name() || 'File' }}</span>
                    @if (downloadable()) {
                        <button type="button" class="cms-btn cms-btn-ghost cms-btn-sm" (click)="download.emit()">
                            <i class="bi bi-download" aria-hidden="true"></i> Download
                        </button>
                    }
                </div>
            }
            @default {
                <div class="cms-media__wait" role="status" aria-live="polite">Loading…</div>
            }
        }
        @if (offersDownload()) {
            <div class="cms-media__actions">
                <button type="button" class="cms-btn cms-btn-ghost cms-btn-sm" (click)="download.emit()">
                    <i class="bi bi-download" aria-hidden="true"></i> Download
                </button>
            </div>
        }
    `,
    styles: [`
        :host {
            display: block;
            --media-accent-color: var(--cms-accent);
            --media-accent-text-color: var(--cms-accent-fg);
            --media-border-color: var(--cms-border);
            --media-border-radius: var(--cms-radius-card);
            --media-font-family: var(--cms-font-sans);
        }
        :host(.cms-media--inline) .cms-media__skin--video { max-width: 320px; }
        .cms-media__skin { display: block; width: 100%; }
        .cms-media__skin--video { aspect-ratio: 16 / 9; }
        .cms-media__file {
            display: flex;
            align-items: center;
            gap: 8px;
            padding: 8px 12px;
            border: 1px solid var(--cms-border);
            border-radius: var(--cms-radius-card);
            background: var(--cms-surface);
            color: var(--cms-text);
        }
        .cms-media__name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .cms-media__wait { padding: 12px; color: var(--cms-text-muted); }
        .cms-media__actions { display: flex; justify-content: flex-end; margin-top: 4px; }
    `],
    host: {
        '[class.cms-media--inline]': 'inline()',
        '[attr.data-shown-as]': 'view()',
    },
})
export class MediaPlayerComponent {
    /** Asks the server how the file may be shown and for a URL that plays it: on first use and on every renewal. */
    readonly ask = input.required<() => Promise<PlaySource>>();
    /** The file's name, for the file row and the player's label. */
    readonly name = input('');
    /** The player draws its controls; without them the bare media element is shown. */
    readonly controls = input(true);
    /** At most 320px wide, for a chat or a list. */
    readonly inline = input(false);
    /** The file row offers Download (the host performs it) when the file does not play. */
    readonly downloadable = input(true);
    /** The player itself offers Download beside it (the viewer's own toolbar button). */
    readonly downloadButton = input(false);

    /** Download was chosen. */
    readonly download = output<void>();
    /** The file does not play here: the server says it is a file, the browser cannot play it, or its URL failed. */
    readonly unplayable = output<void>();

    private readonly loader = inject(ViewerLoaderService);
    private readonly media = viewChild<ElementRef<HTMLMediaElement>>('media');
    private readonly state = signal<PlaybackState | null>(null);
    private readonly ready = signal(false);
    private timer: ReturnType<typeof setTimeout> | null = null;
    private asking = false;
    private destroyed = false;

    protected readonly view = computed<MediaView>(() => {
        const state = this.state();
        if (state === null) return 'loading';
        if (state.failed || !plays(state.source)) return 'file';
        if (!this.ready()) return 'loading';
        return state.source?.shownAs === 'audio' ? 'audio' : 'video';
    });

    protected readonly offersDownload = computed(() =>
        this.downloadButton() && (this.view() === 'video' || this.view() === 'audio'));

    constructor() {
        inject(DestroyRef).onDestroy(() => {
            this.destroyed = true;
            this.clearTimer();
        });

        effect(() => {
            const ask = this.ask();
            untracked(() => void this.start(ask));
        });

        // The media element appears once its player has loaded: its source is set, and its events listened to.
        effect((onCleanup) => {
            const element = this.media()?.nativeElement;
            const source = this.state()?.source;
            if (!element || !source?.playUrl) return;
            untracked(() => {
                if (element.getAttribute('src') !== source.playUrl) {
                    element.src = source.playUrl as string;
                }
            });
            const onError = (): void => this.mediaFailed(element);
            const onMetadata = (): void => this.resume(element);
            element.addEventListener('error', onError);
            element.addEventListener('loadedmetadata', onMetadata);
            onCleanup(() => {
                element.removeEventListener('error', onError);
                element.removeEventListener('loadedmetadata', onMetadata);
            });
        });
    }

    private async start(ask: () => Promise<PlaySource>): Promise<void> {
        this.clearTimer();
        this.ready.set(false);
        let answer: PlaySource;
        try {
            answer = await ask();
        } catch {
            this.fail(createPlayback(null));
            return;
        }
        if (this.destroyed) return;
        const state = createPlayback(answer);
        if (state.failed || !this.browserPlays(answer)) {
            this.fail(gaveUp(state));
            return;
        }
        this.state.set(state);
        this.schedule();
        try {
            await this.loader.loadMediaPlayer(answer.shownAs === 'audio' ? 'audio' : 'video');
        } catch {
            this.fail(gaveUp(state));
            return;
        }
        if (!this.destroyed) this.ready.set(true);
    }

    /** Whether this browser plays the type the server stores the file with. */
    private browserPlays(answer: PlaySource): boolean {
        if (typeof document === 'undefined') return false;
        const probe = document.createElement(answer.shownAs === 'audio' ? 'audio' : 'video');
        return answer.mimeType === null || probe.canPlayType(answer.mimeType) !== '';
    }

    private schedule(): void {
        this.clearTimer();
        const state = this.state();
        const wait = state === null ? null : renewIn(state, Date.now());
        if (wait === null) return;
        this.timer = setTimeout(() => void this.renew(), wait);
    }

    private async renew(): Promise<void> {
        const state = this.state();
        if (state === null || this.asking || this.destroyed) return;
        this.asking = true;
        const element = this.media()?.nativeElement;
        const at = element ? { time: element.currentTime, playing: !element.paused && !element.ended } : null;
        try {
            const answer = await this.ask()();
            if (this.destroyed) return;
            const next = renewed(state, answer, at, Date.now());
            if (next.failed) {
                this.fail(next);
                return;
            }
            this.state.set(next);
            this.schedule();
        } catch {
            this.fail(gaveUp(state));
        } finally {
            this.asking = false;
        }
    }

    private mediaFailed(element: HTMLMediaElement): void {
        const state = this.state();
        if (state === null || element.error === null) return;
        if (afterMediaError(state, Date.now()) === 'renew') {
            void this.renew();
        } else {
            this.fail(gaveUp(state));
        }
    }

    private resume(element: HTMLMediaElement): void {
        const state = this.state();
        if (state === null) return;
        const at = resumeAt(state, element.duration);
        if (at === null) return;
        this.state.set(resumed(state));
        if (at.time > 0) element.currentTime = at.time;
        if (at.playing) void element.play().catch(() => undefined);
    }

    private fail(state: PlaybackState): void {
        this.clearTimer();
        this.state.set(state);
        this.unplayable.emit();
    }

    private clearTimer(): void {
        if (this.timer !== null) {
            clearTimeout(this.timer);
            this.timer = null;
        }
    }
}
