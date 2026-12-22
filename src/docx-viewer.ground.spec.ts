import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import * as library from 'docx-preview';
import JSZip from 'jszip';
import { DocxViewerComponent } from './docx-viewer.component';
import { FileDownloadService } from './file-download.service';
import { ViewerLoaderService } from './viewer-loader.service';
import { drawWordFile } from './word-file';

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
                    parseAsync: () => Promise.resolve({ parts: [] }),
                    renderDocument: (_file: unknown, container: HTMLElement) => { container.innerHTML = DRAWN; return Promise.resolve(); },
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

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PACKAGE = 'http://schemas.openxmlformats.org/package/2006/';

/** A Word file with this body and header, whose links are these addresses, by l0, l1 and on. */
async function wordFile(body: string, links: readonly string[] = [], header = ''): Promise<Blob> {
    const text = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
    const type = (part: string, name: string): string => `<Override PartName="/word/${part}.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.${name}+xml"/>`;
    const zip = new JSZip();
    zip.file('[Content_Types].xml', `<Types xmlns="${PACKAGE}content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>${type('document', 'document.main')}${type('header1', 'header')}</Types>`);
    zip.file('_rels/.rels', `<Relationships xmlns="${PACKAGE}relationships"><Relationship Id="r" Type="${R}/officeDocument" Target="word/document.xml"/></Relationships>`);
    zip.file('word/_rels/document.xml.rels', `<Relationships xmlns="${PACKAGE}relationships">${links.map((address, i) => `<Relationship Id="l${i}" Type="${R}/hyperlink" Target="${text(address)}" TargetMode="External"/>`).join('')}<Relationship Id="h" Type="${R}/header" Target="header1.xml"/><Relationship Id="page" Type="${R}/aFChunk" Target="page.html"/></Relationships>`);
    zip.file('word/page.html', '<p>A page inside the file</p>');
    zip.file('word/header1.xml', `<w:hdr xmlns:w="${W}"><w:p><w:r>${header}</w:r></w:p></w:hdr>`);
    zip.file('word/document.xml', `<w:document xmlns:w="${W}" xmlns:r="${R}"><w:body>${body}<w:sectPr><w:headerReference w:type="default" r:id="h"/></w:sectPr></w:body></w:document>`);
    return new Blob([await zip.generateAsync({ type: 'arraybuffer' })]);
}

async function drawn(file: Blob): Promise<HTMLElement> {
    const into = document.createElement('div');
    await drawWordFile(library, file, into);
    await new Promise(r => setTimeout(r, 20));
    return into;
}

const symbol = (char: string): string => `<w:sym w:font="Symbol" w:char="${char}"/>`;
const NOT_A_NUMBER = '41;&lt;b class=&quot;brought&quot;&gt;x&lt;/b&gt;';

describe('A Word file drawn for viewing', () => {
    it('shows a symbol as the character of its number, and no markup in its place', async () => {
        const into = await drawn(await wordFile(`<w:p><w:r>${symbol('03B1')}${symbol(NOT_A_NUMBER)}</w:r></w:p>`, [], symbol(NOT_A_NUMBER)));

        expect(into.querySelectorAll('.brought').length, 'in the text and in the header').toBe(0);
        const shown = into.textContent ?? '';
        expect(shown).toContain('\u03b1');
        expect(shown.split('\ufffd').length - 1, 'both of the others are shown as an unknown character').toBe(2);
    });

    it('leads only to a page, a mail address or a telephone number', async () => {
        const allowed = ['https://example.test/a?b=c', 'http://example.test/', 'mailto:name@example.test', 'tel:+15550100'];
        const refused = ['javascript:void(0)', ' JavaScript:void(0)', 'java\tscript:void(0)', 'javascript:///%0avoid(0)', 'javascript://a:99999/%0avoid(0)', 'vbscript:x', 'data:text/html,x', 'file:///a', 'ms-word:ofe|u|https://example.test/a.docx', 'ftp://example.test/', 'page.html'];
        const links = [...allowed, ...refused];
        const into = await drawn(await wordFile(links.map((_, i) => `<w:p><w:hyperlink r:id="l${i}"><w:r><w:t>link ${i}</w:t></w:r></w:hyperlink></w:p>`).join(''), links));

        const shown = [...into.querySelectorAll('a')];
        expect(shown.map(a => a.textContent)).toEqual(links.map((_, i) => `link ${i}`));
        expect(shown.map(a => a.getAttribute('href'))).toEqual([...allowed, ...refused.map(() => null)]);
    });

    it('does not draw a page that stands inside the file', async () => {
        const into = await drawn(await wordFile('<w:p><w:r><w:t>Text</w:t></w:r></w:p><w:altChunk r:id="page"/>'));

        expect(into.textContent).toContain('Text');
        expect(into.querySelector('iframe')).toBeNull();
    });
});
