import { Component, signal, viewChild } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { ZoomPanDirective } from './zoom-pan.directive';

@Component({
    standalone: true,
    imports: [ZoomPanDirective],
    template: `
        <div class="box" style="width: 400px; height: 300px; scrollbar-width: none" cmsZoomPan [cmsZoomPanContent]="content">
            <div #content class="content" style="width: 800px; height: 1600px"></div>
        </div>
    `,
})
class HostComponent {
    readonly zoom = viewChild.required(ZoomPanDirective);
}

/** Pinch, pan and double tap act on the content only, through the shared zoom state. Measured in the browser. */
describe('ZoomPanDirective', () => {
    let fixture: ComponentFixture<HostComponent>;
    const box = (): HTMLElement => (fixture.nativeElement as HTMLElement).querySelector('.box')!;
    const content = (): HTMLElement => (fixture.nativeElement as HTMLElement).querySelector('.content')!;
    const drawn = (): number => Number(getComputedStyle(content()).zoom);
    const touch = (type: string, id: number, x: number, y: number, timeStamp?: number): void => {
        const r = box().getBoundingClientRect();
        const e = new PointerEvent(type, { pointerId: id, pointerType: 'touch', clientX: r.left + x, clientY: r.top + y, bubbles: true, cancelable: true });
        if (timeStamp !== undefined) Object.defineProperty(e, 'timeStamp', { value: timeStamp });
        box().dispatchEvent(e);
    };

    beforeEach(() => {
        TestBed.configureTestingModule({ imports: [HostComponent] });
        fixture = TestBed.createComponent(HostComponent);
        fixture.detectChanges();
        document.body.appendChild(fixture.nativeElement);
        fixture.componentInstance.zoom().refresh();
    });

    afterEach(() => (fixture.nativeElement as HTMLElement).remove());

    it('opens the content at fit-to-width, and takes only pans from the browser inside the box', () => {
        expect(drawn()).toBeCloseTo(0.5, 3);
        expect(box().style.touchAction).toBe('pan-x pan-y');
        expect(fixture.componentInstance.zoom().zoomed()).toBe(false);
    });

    it('a two-finger pinch scales the content about the fingers, never below fit', () => {
        touch('pointerdown', 1, 150, 100);
        touch('pointerdown', 2, 250, 100);
        touch('pointermove', 2, 350, 100);
        expect(drawn()).toBeCloseTo(1, 3);
        expect(fixture.componentInstance.zoom().zoomed()).toBe(true);
        touch('pointermove', 2, 155, 100);
        expect(drawn()).toBeCloseTo(0.5, 3);
        touch('pointerup', 1, 150, 100);
        touch('pointerup', 2, 155, 100);
    });

    it('a double tap zooms in at the tap, and a second one goes back to fit', () => {
        touch('pointerdown', 1, 200, 150);
        touch('pointerup', 1, 200, 150, 1000);
        touch('pointerdown', 1, 202, 151);
        touch('pointerup', 1, 202, 151, 1150);
        expect(drawn()).toBeCloseTo(1, 3);
        touch('pointerdown', 1, 200, 150);
        touch('pointerup', 1, 200, 150, 2000);
        touch('pointerdown', 1, 200, 150);
        touch('pointerup', 1, 200, 150, 2100);
        expect(drawn()).toBeCloseTo(0.5, 3);
    });

    it('two taps far apart in time are not a double tap', () => {
        touch('pointerdown', 1, 200, 150);
        touch('pointerup', 1, 200, 150, 1000);
        touch('pointerdown', 1, 200, 150);
        touch('pointerup', 1, 200, 150, 1600);
        expect(drawn()).toBeCloseTo(0.5, 3);
    });

    it('Ctrl with the wheel (a trackpad pinch) zooms; the wheel alone does not', () => {
        const r = box().getBoundingClientRect();
        box().dispatchEvent(new WheelEvent('wheel', { deltaY: 100, clientX: r.left + 200, clientY: r.top + 150, bubbles: true, cancelable: true }));
        expect(drawn()).toBeCloseTo(0.5, 3);
        box().dispatchEvent(new WheelEvent('wheel', { deltaY: -200, ctrlKey: true, clientX: r.left + 200, clientY: r.top + 150, bubbles: true, cancelable: true }));
        expect(drawn()).toBeGreaterThan(0.5);
    });
});

@Component({
    standalone: true,
    imports: [ZoomPanDirective],
    template: `
        <div class="dialog" style="display: flex; width: 600px; height: 300px; overflow: hidden">
            <div style="flex: 1; display: flex">
                <div style="width: 100%; min-height: 0; display: flex; flex-direction: column">
                    <div class="box" style="width: 100%; flex: 1" cmsZoomPan [cmsZoomPanContent]="content">
                        <div #content class="content" style="padding: 8px 24px"><section [style.width.px]="sheet()" style="height: 1600px"></section></div>
                    </div>
                </div>
            </div>
        </div>
    `,
})
class GrowingHostComponent {
    readonly zoom = viewChild.required(ZoomPanDirective);
    readonly sheet = signal(800);
}

/** A host whose boxes grow with what they hold, as a dialog's flex rows do: the fit is the host's width, and stays. */
describe('ZoomPanDirective in a host that grows with its content', () => {
    let fixture: ComponentFixture<GrowingHostComponent>;
    const part = (name: string): HTMLElement => (fixture.nativeElement as HTMLElement).querySelector(`.${name}`)!;
    const drawn = (): number => Number(getComputedStyle(part('content')).zoom);
    const frames = async (count: number): Promise<void> => {
        for (let i = 0; i < count; i++) await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    };

    async function open(sheet = 800): Promise<number> {
        TestBed.configureTestingModule({ imports: [GrowingHostComponent] });
        fixture = TestBed.createComponent(GrowingHostComponent);
        fixture.componentInstance.sheet.set(sheet);
        document.body.appendChild(fixture.nativeElement);
        fixture.detectChanges();
        fixture.componentInstance.zoom().refresh();
        return drawn();
    }

    afterEach(() => (fixture.nativeElement as HTMLElement).remove());

    it('keeps the fit it opened at, and the box inside the host', async () => {
        const opened = await open();
        await frames(30);
        expect(drawn()).toBe(opened);
        expect(part('box').offsetWidth).toBeLessThanOrEqual(600);
    });

    it('fits again when the host is resized, and not for a few pixels', async () => {
        const opened = await open();
        await frames(2);
        part('dialog').style.width = '602px';
        await frames(5);
        expect(drawn()).toBe(opened);
        part('dialog').style.width = '300px';
        await frames(5);
        expect(drawn()).toBeCloseTo(opened / 2, 1);
        const narrow = drawn();
        await frames(20);
        expect(drawn()).toBe(narrow);
    });

    it('never fits a small content larger than five times its size', async () => {
        await open(20);
        await frames(5);
        expect(drawn()).toBeLessThanOrEqual(5);
    });
});
