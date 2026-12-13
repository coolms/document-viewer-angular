import { vi } from 'vitest';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { PlaySource } from '@coolms/ui-client';

import { MediaPlayerComponent } from './media-player.component';
import { ViewerLoaderService } from './viewer-loader.service';

/**
 * The player plays what the server says plays, from the URL it signs, asks again before that URL expires and once
 * after a media error, and resumes where it was; a file the server says is a file, or one whose URL keeps failing, is
 * shown by its name with a Download. Video.js itself is not loaded here (its elements stay plain); the media element
 * inside is the browser's own, playing a WAV made in the test.
 */

/** A second of silence as a WAV data URL, 8 kHz mono 8-bit: a source every browser plays, with no network. */
function wav(seconds = 1): string {
    const rate = 8000;
    const samples = rate * seconds;
    const bytes = new Uint8Array(44 + samples);
    const view = new DataView(bytes.buffer);
    const text = (at: number, s: string): void => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
    text(0, 'RIFF');
    view.setUint32(4, 36 + samples, true);
    text(8, 'WAVEfmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, rate, true);
    view.setUint32(28, rate, true);
    view.setUint16(32, 1, true);
    view.setUint16(34, 8, true);
    text(36, 'data');
    view.setUint32(40, samples, true);
    bytes.fill(128, 44);
    let binary = '';
    bytes.forEach((b) => (binary += String.fromCharCode(b)));
    return `data:audio/wav;base64,${btoa(binary)}`;
}

function answer(over: Partial<PlaySource> = {}): PlaySource {
    return {
        shownAs: 'audio',
        mimeType: 'audio/wav',
        playUrl: wav(),
        playUrlExpiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
        ...over,
    };
}

@Component({
    standalone: true,
    imports: [MediaPlayerComponent],
    template: `<cms-media-player [ask]="ask()" name="Voice note.wav" [downloadButton]="button()"
                                 (download)="downloads = downloads + 1" (unplayable)="unplayable = unplayable + 1" />`,
})
class HostComponent {
    readonly ask = signal<() => Promise<PlaySource>>(() => Promise.resolve(answer()));
    readonly button = signal(false);
    downloads = 0;
    unplayable = 0;
}

describe('MediaPlayerComponent', () => {
    let loads: string[];

    beforeEach(() => {
        loads = [];
        TestBed.configureTestingModule({
            imports: [HostComponent],
            providers: [{
                provide: ViewerLoaderService,
                useValue: { loadMediaPlayer: (kind: string) => (loads.push(kind), Promise.resolve()) },
            }],
        });
    });

    async function mount(ask: () => Promise<PlaySource>, button = false) {
        const fixture = TestBed.createComponent(HostComponent);
        fixture.componentInstance.ask.set(ask);
        fixture.componentInstance.button.set(button);
        fixture.detectChanges();
        await vi.waitFor(() => {
            fixture.detectChanges();
            const shown = (fixture.nativeElement as HTMLElement).querySelector('cms-media-player')?.getAttribute('data-shown-as');
            if (shown === 'loading' || shown == null) throw new Error('still loading');
        });
        return fixture;
    }

    const root = (fixture: { nativeElement: unknown }): HTMLElement => fixture.nativeElement as HTMLElement;

    it('plays an audio answer in the compact audio player, from the URL the server signed', async () => {
        const fixture = await mount(() => Promise.resolve(answer()));
        const audio = root(fixture).querySelector('audio-player audio-skin audio') as HTMLAudioElement;
        expect(audio).not.toBeNull();
        expect(audio.getAttribute('src')).toMatch(/^data:audio\/wav;base64,/);
        expect(audio.getAttribute('aria-label')).toBe('Voice note.wav');
        expect(loads).toEqual(['audio']);
        expect(root(fixture).querySelector('video')).toBeNull();
    });

    it('draws a video answer in the video player, and offers its own Download only when asked to', async () => {
        const video = answer({ shownAs: 'video', mimeType: 'video/webm', playUrl: '/never-loaded.webm' });
        const plain = await mount(() => Promise.resolve(video));
        expect(root(plain).querySelector('video-player video-skin video')).not.toBeNull();
        expect(loads).toEqual(['video']);
        expect(root(plain).querySelector('.cms-media__actions')).toBeNull();
        plain.destroy();

        const withButton = await mount(() => Promise.resolve(video), true);
        const button = root(withButton).querySelector('.cms-media__actions button') as HTMLButtonElement;
        expect(button.textContent).toContain('Download');
        button.click();
        expect(withButton.componentInstance.downloads).toBe(1);
    });

    it('shows a file the server says is a file by its name, with a Download, and loads no player', async () => {
        const fixture = await mount(() => Promise.resolve(answer({ shownAs: 'file', playUrl: null, playUrlExpiresAt: null })));
        const row = root(fixture).querySelector('.cms-media__file') as HTMLElement;
        expect(row.textContent).toContain('Voice note.wav');
        expect(loads).toEqual([]);
        expect(fixture.componentInstance.unplayable).toBe(1);
        (row.querySelector('button') as HTMLButtonElement).click();
        expect(fixture.componentInstance.downloads).toBe(1);
    });

    it('shows the file when this browser cannot play the type the server stores it with, and loads no player', async () => {
        const fixture = await mount(() => Promise.resolve(answer({ shownAs: 'video', mimeType: 'video/x-no-such-format' })));
        expect(root(fixture).querySelector('.cms-media__file')).not.toBeNull();
        expect(root(fixture).querySelector('video')).toBeNull();
        expect(loads).toEqual([]);
        expect(fixture.componentInstance.unplayable).toBe(1);
    });

    it('shows the file when the server refuses to answer', async () => {
        const fixture = await mount(() => Promise.reject(new Error('404')));
        expect(root(fixture).querySelector('.cms-media__file')).not.toBeNull();
        expect(fixture.componentInstance.unplayable).toBe(1);
    });

    it('asks for a new URL a minute before the one in use expires, and resumes where it was', async () => {
        let asked = 0;
        const ask = (): Promise<PlaySource> => {
            asked += 1;
            // The first URL expires in 61 seconds, so the renewal comes due in one.
            const expires = asked === 1 ? Date.now() + 61_000 : Date.now() + 15 * 60_000;
            return Promise.resolve(answer({ playUrl: `${wav(2)}#${asked}`, playUrlExpiresAt: new Date(expires).toISOString() }));
        };
        const fixture = await mount(ask);
        const audio = root(fixture).querySelector('audio') as HTMLAudioElement;
        await vi.waitFor(() => expect(audio.readyState).toBeGreaterThanOrEqual(1));
        audio.currentTime = 1.25;
        await vi.waitFor(() => expect(asked).toBe(2), { timeout: 4000 });
        await vi.waitFor(() => {
            fixture.detectChanges();
            expect(audio.getAttribute('src')).toMatch(/#2$/);
        });
        await vi.waitFor(() => expect(audio.currentTime).toBeCloseTo(1.25, 1), { timeout: 4000 });
        expect(fixture.componentInstance.unplayable).toBe(0);
    });

    it('asks again once after a media error, and shows the file when the new URL fails too', async () => {
        let asked = 0;
        const ask = (): Promise<PlaySource> => {
            asked += 1;
            return Promise.resolve(answer({ playUrl: `/no-such-recording-${asked}.wav` }));
        };
        const fixture = await mount(ask);
        await vi.waitFor(() => {
            fixture.detectChanges();
            expect(root(fixture).querySelector('.cms-media__file')).not.toBeNull();
        }, { timeout: 8000 });
        expect(asked).toBe(2);
        expect(fixture.componentInstance.unplayable).toBe(1);
    });
});
