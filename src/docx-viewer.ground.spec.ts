import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { DocxViewerComponent } from './docx-viewer.component';
import { FileDownloadService } from './file-download.service';
import { ViewerLoaderService } from './viewer-loader.service';

/** What the library draws: its own frame, gray and 30px wide, and the pages in it, with its own styles. */
const DRAWN = `
    <style>
        .cms-docx-content-wrapper { background: gray; padding: 30px; padding-bottom: 0px; display: flex; flex-flow: column; align-items: center; }
        .cms-docx-content-wrapper>section.cms-docx-content { background: white; margin-bottom: 30px; }
    </style>
    <div class="cms-docx-content-wrapper">
        <section class="cms-docx-content" style="width: 800px; height: 1000px"></section>
        <section class="cms-docx-content" style="width: 800px; height: 1000px"></section>
    </div>`;

/** One even ground behind the pages, the same margin around each, whether the box is narrower than a page or wider. */
describe('DocxViewerComponent: the ground behind the pages', () => {
    for (const width of [400, 1200]) {
        it(`is even, with equal margins, in a box ${width} pixels wide`, async () => {
            TestBed.configureTestingModule({
                imports: [HttpClientTestingModule, DocxViewerComponent],
                providers: [{ provide: FileDownloadService, useValue: {} }, { provide: ViewerLoaderService, useValue: { loadDocxPreview: () => Promise.resolve({
                    renderAsync: (_blob: Blob, container: HTMLElement) => { container.innerHTML = DRAWN; return Promise.resolve(); },
                }) } }],
            });
            const fixture = TestBed.createComponent(DocxViewerComponent);
            const root = fixture.nativeElement as HTMLElement;
            root.style.cssText = `width: ${width}px; height: 600px`;
            document.body.appendChild(root);
            fixture.componentRef.setInput('url', '/a.docx');
            fixture.detectChanges();
            for (let i = 0; i < 4; i++) await new Promise(r => setTimeout(r, 5));
            TestBed.inject(HttpTestingController).expectOne('/a.docx').flush(new Blob(['x']));
            for (let i = 0; i < 4; i++) { await new Promise(r => requestAnimationFrame(() => setTimeout(r, 5))); fixture.detectChanges(); }

            const box = root.querySelector<HTMLElement>('.cms-docx-viewer')!;
            const ground = root.querySelector<HTMLElement>('.cms-docx-viewer__container')!;
            const frame = root.querySelector<HTMLElement>('.cms-docx-content-wrapper')!;
            const pages = [...root.querySelectorAll<HTMLElement>('section')].map(p => p.getBoundingClientRect());
            expect(getComputedStyle(frame).backgroundColor, 'the library\'s frame has no colour').toBe('rgba(0, 0, 0, 0)');
            expect(getComputedStyle(ground).backgroundColor).toBe(getComputedStyle(box).backgroundColor);
            const all = ground.getBoundingClientRect();
            expect(all.width, 'the ground is never narrower than a page').toBeGreaterThanOrEqual(pages[0].width);
            const above = pages[0].top - all.top;
            expect(above).toBeGreaterThan(0);
            expect(Math.abs(pages[1].top - pages[0].bottom - above), 'between the pages as above the first').toBeLessThan(1.5);
            expect(Math.abs(all.bottom - pages[1].bottom - above), 'and below the last').toBeLessThan(1.5);
            expect(Math.abs((pages[0].left - all.left) - (all.right - pages[0].right)), 'as much on either side').toBeLessThan(1.5);
            root.remove();
        });
    }
});
