import { DestroyRef, Directive, ElementRef, NgZone, inject, input } from '@angular/core';
import { doubleTap, isZoomed, openZoom, pinch, resize, type Point, type Size, type ZoomState } from '@coolms/ui-client';

/** Two taps within this many milliseconds and pixels are a double tap. */
const DOUBLE_TAP_MS = 300;
const DOUBLE_TAP_PX = 30;

/**
 * Pinch, pan and double tap on a viewer's content only: the element this sits on is the content's scroll box, and
 * `cmsZoomPanContent` the content inside it. The header and the bars around it never move, and the page's own zoom is
 * left alone (the box takes `touch-action: pan-x pan-y`, so a pinch inside it is the viewer's, not the browser's).
 *
 * A double tap is a touch's: a mouse's double click is left to the host (the viewer dialog toggles full screen on it),
 * and a trackpad pinch arrives as Ctrl with the wheel. The scale, the bounds and the double tap are @coolms/ui-client's
 * zoom state; this only measures, feeds it the
 * gestures and draws it. The content is drawn with CSS `zoom`, which changes its layout size, so the box's own scroll
 * still pans it with a finger, the wheel, the scrollbars and the keys; the state's offsets are the box's scroll.
 */
@Directive({
    selector: '[cmsZoomPan]',
    standalone: true,
    exportAs: 'cmsZoomPan',
    host: { style: 'touch-action: pan-x pan-y; overflow: auto;' },
})
export class ZoomPanDirective {
    /** The content the box scrolls; drawn at the state's scale. */
    readonly cmsZoomPanContent = input.required<HTMLElement>();
    /** The content's size at scale 1; its scroll size unless a host knows better (a page column centred in it). */
    readonly cmsZoomPanMeasure = input<((content: HTMLElement) => Size) | null>(null);

    private readonly box = inject(ElementRef<HTMLElement>).nativeElement as HTMLElement;
    private readonly zone = inject(NgZone);
    private state: ZoomState | null = null;
    private readonly pointers = new Map<number, Point>();
    private lastSpread = 0;
    private lastTap: { at: Point; time: number } | null = null;

    constructor() {
        const destroyRef = inject(DestroyRef);
        this.zone.runOutsideAngular(() => {
            const on = <K extends keyof HTMLElementEventMap>(type: K, fn: (e: HTMLElementEventMap[K]) => void, passive = true): void => {
                this.box.addEventListener(type, fn as EventListener, { passive });
                destroyRef.onDestroy(() => this.box.removeEventListener(type, fn as EventListener));
            };
            on('pointerdown', (e) => this.down(e));
            on('pointermove', (e) => this.move(e), false);
            on('pointerup', (e) => this.up(e));
            on('pointercancel', (e) => this.pointers.delete(e.pointerId));
            on('wheel', (e) => this.wheel(e), false);
            if (typeof ResizeObserver === 'function') {
                const observer = new ResizeObserver(() => this.resized());
                observer.observe(this.box);
                destroyRef.onDestroy(() => observer.disconnect());
            }
        });
    }

    /** The content was drawn anew (a document loaded): measured again and opened at fit-to-width. */
    refresh(): void {
        const content = this.cmsZoomPanContent();
        content.style.setProperty('zoom', '1');
        this.state = openZoom(this.boxSize(), this.measure(content));
        this.draw();
    }

    /** The scale the content is drawn at; 1 before it is measured. */
    scale(): number {
        return this.state?.scale ?? 1;
    }

    private measure(content: HTMLElement): Size {
        const own = this.cmsZoomPanMeasure();
        return own !== null ? own(content) : { width: content.scrollWidth, height: content.scrollHeight };
    }

    private boxSize(): Size {
        return { width: this.box.clientWidth, height: this.box.clientHeight };
    }

    private at(e: { clientX: number; clientY: number }): Point {
        const r = this.box.getBoundingClientRect();
        return { x: e.clientX - r.left, y: e.clientY - r.top };
    }

    /** The state with the offsets the box's scroll now has: a finger, the wheel or a key may have moved it. */
    private synced(): ZoomState | null {
        if (this.state === null) return null;
        const s = this.state;
        const wide = s.content.width * s.scale > s.box.width;
        const tall = s.content.height * s.scale > s.box.height;
        return { ...s, x: wide ? -this.box.scrollLeft : s.x, y: tall ? -this.box.scrollTop : s.y };
    }

    private apply(next: ZoomState | null): void {
        if (next === null) return;
        this.state = next;
        this.draw();
    }

    private draw(): void {
        const s = this.state;
        if (s === null) return;
        this.cmsZoomPanContent().style.setProperty('zoom', String(s.scale));
        this.box.scrollLeft = s.content.width * s.scale > s.box.width ? -s.x : 0;
        this.box.scrollTop = s.content.height * s.scale > s.box.height ? -s.y : 0;
    }

    private down(e: PointerEvent): void {
        if (e.pointerType !== 'touch') return;
        this.pointers.set(e.pointerId, this.at(e));
        if (this.pointers.size === 2) this.lastSpread = this.spread();
    }

    private move(e: PointerEvent): void {
        if (!this.pointers.has(e.pointerId)) return;
        this.pointers.set(e.pointerId, this.at(e));
        if (this.pointers.size !== 2 || this.lastSpread <= 0) return;
        e.preventDefault();
        const spread = this.spread();
        const [a, b] = [...this.pointers.values()];
        const s = this.synced();
        if (s !== null) this.apply(pinch(s, spread / this.lastSpread, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }));
        this.lastSpread = spread;
    }

    private up(e: PointerEvent): void {
        const wasPinch = this.pointers.size === 2;
        this.pointers.delete(e.pointerId);
        if (this.pointers.size < 2) this.lastSpread = 0;
        if (e.pointerType !== 'touch' || wasPinch) return;
        const at = this.at(e);
        const now = e.timeStamp;
        const last = this.lastTap;
        if (last !== null && now - last.time < DOUBLE_TAP_MS && Math.hypot(at.x - last.at.x, at.y - last.at.y) < DOUBLE_TAP_PX) {
            this.lastTap = null;
            this.tapTwice(at);
        } else {
            this.lastTap = { at, time: now };
        }
    }

    private tapTwice(at: Point): void {
        const s = this.synced();
        if (s !== null) this.apply(doubleTap(s, at));
    }

    /** Ctrl with the wheel (a trackpad's pinch) scales about the pointer; the wheel alone scrolls as ever. */
    private wheel(e: WheelEvent): void {
        if (!e.ctrlKey) return;
        e.preventDefault();
        const s = this.synced();
        if (s !== null) this.apply(pinch(s, Math.exp(-e.deltaY / 200), this.at(e)));
    }

    private resized(): void {
        const s = this.synced();
        if (s === null) return;
        this.apply(resize(s, this.boxSize()));
    }

    private spread(): number {
        const [a, b] = [...this.pointers.values()];
        return a !== undefined && b !== undefined ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
    }

    /** Whether the content is zoomed in past fit-to-width (for a host that shows it). */
    zoomed(): boolean {
        return this.state !== null && isZoomed(this.state);
    }
}
