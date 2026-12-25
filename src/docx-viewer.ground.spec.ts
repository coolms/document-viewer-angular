import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import * as library from 'docx-preview';
import JSZip from 'jszip';
import { DocxViewerComponent } from './docx-viewer.component';
import { FileDownloadService } from './file-download.service';
import { ViewerLoaderService } from './viewer-loader.service';
import { drawWordFile, ownRules } from './word-file';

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

            const placed = document.createElement('div');
            placed.style.cssText = 'position: fixed; inset: -50px; background: red';
            frame.appendChild(placed);
            root.style.marginTop = '80px';
            const edge = ground.getBoundingClientRect();
            expect(edge.top, 'the box stands away from the window\'s edge').toBeGreaterThan(20);
            const above5 = document.elementFromPoint(edge.left + 5, edge.top - 5);
            expect(above5, 'what a file places at a fixed position is cut at the edge of its box').not.toBe(placed);
            expect(placed.getBoundingClientRect().height, 'and measured by that box').toBeCloseTo(edge.height + 100, 0);
            root.remove();
        });
    }
});

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PACKAGE = 'http://schemas.openxmlformats.org/package/2006/';

/** A Word file with this body and header, whose links are these addresses, by l0, l1 and on, and with these styles. */
async function wordFile(body: string, links: readonly string[] = [], header = '', styles = '', page = ''): Promise<Blob> {
    const text = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
    const type = (part: string, name: string): string => `<Override PartName="/word/${part}.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.${name}+xml"/>`;
    const zip = new JSZip();
    const inside = body.includes('"page"') ? `<Relationship Id="page" Type="${R}/aFChunk" Target="page.html"/>` : '';
    const styled = styles === '' ? '' : `<Relationship Id="styles" Type="${R}/styles" Target="styles.xml"/>`;
    zip.file('[Content_Types].xml', `<Types xmlns="${PACKAGE}content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>${type('document', 'document.main')}${type('header1', 'header')}${styled && type('styles', 'styles')}</Types>`);
    zip.file('_rels/.rels', `<Relationships xmlns="${PACKAGE}relationships"><Relationship Id="r" Type="${R}/officeDocument" Target="word/document.xml"/></Relationships>`);
    zip.file('word/_rels/document.xml.rels', `<Relationships xmlns="${PACKAGE}relationships">${links.map((address, i) => `<Relationship Id="l${i}" Type="${R}/hyperlink" Target="${text(address)}" TargetMode="External"/>`).join('')}<Relationship Id="h" Type="${R}/header" Target="header1.xml"/>${inside}${styled}</Relationships>`);
    if (styles !== '') zip.file('word/styles.xml', `<w:styles xmlns:w="${W}">${styles}</w:styles>`);
    zip.file('word/page.html', '<p>A page inside the file</p>');
    zip.file('word/header1.xml', `<w:hdr xmlns:w="${W}"><w:p><w:r>${header}</w:r></w:p></w:hdr>`);
    zip.file('word/document.xml', `<w:document xmlns:w="${W}" xmlns:r="${R}"><w:body>${body}<w:sectPr><w:headerReference w:type="default" r:id="h"/>${page}</w:sectPr></w:body></w:document>`);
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

    it('says when a part of the file is not shown, and nothing when all of it is', async () => {
        const parts = [
            await wordFile('<w:p><w:r><w:t>Text</w:t></w:r></w:p>'),
            await wordFile('<w:tbl><w:tr><w:tc><w:altChunk r:id="page"/><w:p/></w:tc></w:tr></w:tbl>'),
            await wordFile('<w:p><w:r><w:t>Text again</w:t></w:r></w:p>'),
        ];
        TestBed.configureTestingModule({
            imports: [HttpClientTestingModule, DocxViewerComponent],
            providers: [{ provide: FileDownloadService, useValue: {} }, { provide: ViewerLoaderService, useValue: { loadDocxPreview: () => Promise.resolve(library) } }],
        });
        const fixture = TestBed.createComponent(DocxViewerComponent);
        const said: (string | undefined)[] = [];
        for (const [i, file] of parts.entries()) {
            let isDrawn = false;
            const drawn = fixture.componentInstance.loaded.subscribe(() => { isDrawn = true; });
            fixture.componentRef.setInput('url', `/${i}.docx`);
            fixture.detectChanges();
            await new Promise(r => setTimeout(r, 5));
            TestBed.inject(HttpTestingController).expectOne(`/${i}.docx`).flush(file);
            for (let turn = 0; turn < 200 && !isDrawn; turn++) await new Promise(r => setTimeout(r, 5));
            fixture.detectChanges();
            expect(isDrawn, `file ${i} is drawn`).toBe(true);
            said.push((fixture.nativeElement as HTMLElement).querySelector('[role=status]')?.textContent ?? undefined);
            drawn.unsubscribe();
        }

        expect(said).toEqual([undefined, 'A part of this file is not shown.', undefined]);
    });

    /** A paragraph in the file's style `Look`: a run of it in this font and in red. */
    const look = (font: string): Promise<Blob> => wordFile(
        '<w:p><w:pPr><w:pStyle w:val="Look"/></w:pPr><w:r><w:t>Text</w:t></w:r></w:p>', [], '',
        `<w:style w:type="paragraph" w:styleId="Look"><w:name w:val="Look"/><w:rPr><w:rFonts w:ascii="${font}"/><w:color w:val="FF0000"/></w:rPr></w:style>`,
    );

    for (const [font, how] of [
        ['Page Serif', 'an ordinary name'],
        ["x'; } .beside { color: rgb(1, 2, 3) } p { font-family: 'y", 'a name that ends its rule and begins another'],
    ]) {
        it(`keeps its look to its own pages: ${how}`, async () => {
            const beside = document.body.appendChild(document.createElement('p'));
            beside.className = 'beside';
            const before = getComputedStyle(beside).color;
            const into = await drawn(await look(font));
            document.body.appendChild(into);

            expect(getComputedStyle(beside).color).toBe(before);
            expect(into.querySelector('style')!.textContent).not.toContain('.beside');
            const run = [...into.querySelectorAll('span')].find(span => span.textContent === 'Text')!;
            if (font === 'Page Serif') {
                expect(getComputedStyle(run).color, 'the style of the file').toBe('rgb(255, 0, 0)');
                expect(getComputedStyle(run).fontFamily).toContain('Page Serif');
            }
            into.remove();
            beside.remove();
        });
    }

    it('asks for nothing outside the file in the style of a drawing', async () => {
        const into = await drawn(await wordFile('<w:p><w:r><w:pict><v:rect xmlns:v="urn:schemas-microsoft-com:vml" style="width:20px;height:10px;background-image:url(https://example.test/a)"/></w:pict></w:r></w:p>'));
        const drawing = into.querySelector('svg')!;

        expect(drawing.style.width, 'its size stays').toBe('20px');
        expect(drawing.getAttribute('style')).not.toContain('example.test');
    });

    it('keeps every rule the library makes for an ordinary file', async () => {
        const styles = document.createElement('div');
        await library.renderDocument(await library.parseAsync(await look('Page Serif')), document.createElement('div'), styles, { className: 'cms-docx-content', inWrapper: true });
        const made = [...styles.querySelectorAll('style')].map(sheet => sheet.textContent ?? '').join('\n');
        const count = (text: string): number => { const sheet = new CSSStyleSheet(); sheet.replaceSync(text); return sheet.cssRules.length; };

        expect(count(made)).toBeGreaterThan(10);
        expect(count(ownRules(made))).toBe(count(made));
    });
});

/** The page of each section as it is drawn: its width, its least height, and its margins from the top round to the left. */
async function pagesOf(body: string, page: string): Promise<string[]> {
    const into = await drawn(await wordFile(body, [], '<w:t>Head</w:t>', '', page));
    return [...into.querySelectorAll('section')].map(({ style: s }) =>
        [s.width, s.minHeight, s.paddingTop, s.paddingRight, s.paddingBottom, s.paddingLeft].map(length => parseFloat(length)).join(' '));
}

describe('The page of a Word file', () => {
    const TEXT = '<w:p><w:r><w:t>Text</w:t></w:r></w:p>';
    const A4 = '595.3 841.9 72 72 72 72';
    const PAGES: readonly [string, string, string][] = [
        ['none named', '', A4],
        ['a size alone', '<w:pgSz w:w="12240" w:h="15840"/>', '612 792 72 72 72 72'],
        ['a width alone', '<w:pgSz w:w="12240"/>', '612 841.9 72 72 72 72'],
        ['a size of nothing', '<w:pgSz w:w="0" w:h="none"/>', A4],
        ['margins alone, one of them nothing and one no length', '<w:pgMar w:top="720" w:left="0" w:right="none"/>', '595.3 841.9 36 72 72 0'],
        ['all of it named', '<w:pgSz w:w="16838" w:h="11906" w:orient="landscape"/><w:pgMar w:top="200" w:right="400" w:bottom="600" w:left="800"/>', '841.9 595.3 10 20 30 40'],
    ];
    for (const [how, page, seen] of PAGES) {
        it(`is as the file says, and A4 with an inch around where it says nothing: ${how}`, async () => {
            expect(await pagesOf(TEXT, page)).toEqual([seen]);
        });
    }

    it('is given to a section in the middle of the file too', async () => {
        const first = '<w:p><w:pPr><w:sectPr/></w:pPr><w:r><w:t>One</w:t></w:r></w:p>';
        expect(await pagesOf(first + TEXT, '<w:pgSz w:w="12240" w:h="15840"/>')).toEqual([A4, '612 792 72 72 72 72']);
    });
});

describe('The rules kept of a Word file', () => {
    const OWN = '.cms-docx-content';

    for (const rule of [
        `${OWN} { color: red; }`,
        `${OWN}-wrapper > section${OWN} { color: red; }`,
        `${OWN} p, p${OWN}_look span { color: red; }`,
        `p${OWN}-num-1-0::before { content: "\\9 " counter(a); counter-increment: a 1; }`,
        `${OWN} { background-image: url("data:image/png;base64,AAAA"); }`,
        `${OWN}-wrapper { --picture: url(blob:http://localhost/1); }`,
    ]) {
        it(`are those about its pages: ${rule}`, () => expect(ownRules(rule)).toBe(asWritten(rule)));
    }

    for (const rule of [
        'body { color: red }',
        `${OWN}, body { color: red }`,
        `${OWN}s { color: red }`,
        `body ${OWN} { color: red }`,
        `:root:has(${OWN}) { color: red }`,
        '@media all { body { color: red } }',
        '@import url(https://example.test/a.css);',
        '@keyframes a { from { color: red } }',
    ]) {
        it(`are none of the rest: ${rule}`, () => expect(ownRules(rule)).toBe(''));
    }

    it('are without what is nested in them', () => {
        const kept = ownRules(`${OWN} { color: red; body:has(&) { color: blue } }`);
        expect(kept).toContain('color: red');
        expect(kept).not.toContain('blue');
    });

    for (const value of [
        'background: url(https://example.test/a)',
        'background: url("/a") var(--b)',
        'background-image: image-set("https://example.test/a" 1x)',
        '--a: url(https://example.test/a)',
        '--a: u\\72l("https://example.test/a")',
    ]) {
        it(`name no address outside the file: ${value}`, () => {
            const kept = ownRules(`${OWN} { ${value} }\n${OWN} p { color: red }`);
            expect(kept).not.toMatch(/example|\/a/);
            expect(kept).toContain('color: red');
        });
    }

    it('bring no font under the name of one the page is written in', () => {
        const before = document.body.style.fontFamily;
        document.body.style.fontFamily = '"Page Sans", sans-serif';
        const face = (name: string): string => `@font-face { font-family: ${name}; src: url(data:font/woff2;base64,AAAA); }`;
        const kept = ownRules(`${face("'page sans'")} ${face("'File Sans'")}`);
        document.body.style.fontFamily = before;

        expect(kept).toContain('File Sans');
        expect(kept).not.toMatch(/page sans/i);
    });
});

/** The rule as the browser writes it. */
function asWritten(rule: string): string {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(rule);
    return sheet.cssRules[0].cssText;
}
