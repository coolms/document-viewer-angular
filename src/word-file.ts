import { wholeLink } from '@coolms/ui-client';

/** The library that draws a Word file, as far as it is used here. */
export interface WordFileLibrary {
    parseAsync(file: Blob, options?: object): Promise<unknown>;
    renderDocument(model: unknown, into: HTMLElement, styles?: HTMLElement, options?: object): Promise<unknown>;
}

/** The class of every element the library draws, or the beginning of it. */
const OWN = 'cms-docx-content';

const OPTIONS = {
    className: OWN,
    inWrapper: true,
    ignoreWidth: false,
    ignoreHeight: false,
    // A page or another document inside the file is not drawn: whoever asks for the drawing is told.
    renderAltChunks: false,
};

/** What a section of the file says about its page, as the library reads it: lengths with their unit. */
interface PageOfASection {
    pageSize?: Record<string, string | null | undefined>;
    pageMargins?: Record<string, string | null | undefined>;
}

/** The page of a file that names none: A4 with an inch on each side, the page the Word editor opens it with. */
const PAPER = { width: '595.30pt', height: '841.90pt' };
const MARGINS = { left: '72.00pt', right: '72.00pt', top: '72.00pt', bottom: '72.00pt', header: '36.00pt', footer: '36.00pt' };

/**
 * Draws a Word file: its text, its look, its pictures, and links that lead to a page, a mail address or a number.
 * Answers whether all of it is drawn: a page or another document that stands inside the file is not.
 */
export async function drawWordFile(library: WordFileLibrary, file: Blob, into: HTMLElement): Promise<boolean> {
    const model = await library.parseAsync(file, OPTIONS);
    const isWhole = plain(model);
    withPages(model);
    // The styles are drawn apart, where nothing of them applies, and only what is about the file's pages comes back.
    const styles = document.createElement('div');
    await library.renderDocument(model, into, styles, OPTIONS);
    for (const link of into.querySelectorAll('a[href=""]')) link.removeAttribute('href');
    for (const drawn of into.querySelectorAll<HTMLElement | SVGElement>('[style]')) withoutAddresses(drawn.style);
    const own = document.createElement('style');
    own.textContent = [...styles.querySelectorAll('style')].map(sheet => ownRules(sheet.textContent ?? '')).join('\n');
    into.prepend(own);
    return isWhole;
}

/**
 * The rules of one of the library's sheets that are about what it draws, as the browser reads them. The library writes
 * the file's names and values into its sheets as they stand, so a name could end its rule and begin another.
 */
export function ownRules(text: string): string {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(text);
    const kept: string[] = [];
    for (const rule of sheet.cssRules) {
        if (rule instanceof CSSStyleRule && rule.selectorText.split(',').every(isOwn)) {
            withoutAddresses(rule.style);
            // Put together anew: what is nested in a rule may be about another part of the page.
            kept.push(`${rule.selectorText} { ${rule.style.cssText} }`);
        } else if (rule instanceof CSSFontFaceRule && !isFontOfThePage(rule.style.getPropertyValue('font-family'))) {
            withoutAddresses(rule.style);
            kept.push(rule.cssText);
        }
    }
    return kept.join('\n');
}

/** Whether a selector begins at an element the library drew: what it leads to is then inside the file's pages. */
function isOwn(selector: string): boolean {
    return new RegExp(`^\\s*[a-z]*\\.${OWN}(?![a-z0-9])`, 'i').test(selector);
}

/** Whether the page itself is written in a font of this name: the file's own under it would change the page's text. */
function isFontOfThePage(name: string): boolean {
    const plainly = (family: string): string => family.replace(/["']/g, '').trim().toLowerCase();
    const loaded = [...document.fonts].map(font => font.family);
    return [...getComputedStyle(document.body).fontFamily.split(','), ...loaded].map(plainly).includes(plainly(name));
}

/** Takes away what names an address outside the file; the file's own pictures and fonts are `blob:` or `data:`. */
function withoutAddresses(style: CSSStyleDeclaration): void {
    for (const name of [...style]) {
        const value = style.getPropertyValue(name);
        // A variable's value stands as it was written, escapes and all.
        if (namesAddress(value) || (name.startsWith('--') && value.includes('\\'))) style.removeProperty(name);
    }
    // A shorthand that holds a variable gives no value of its parts: then the whole of it goes.
    if (namesAddress(style.cssText)) style.cssText = '';
}

/**
 * Gives every section the size and the margins its page does not name. The library has none of its own: it draws such
 * a page as wide as its longest paragraph, with the text at the edge.
 */
function withPages(model: unknown): void {
    const body = (model as { documentPart?: { body?: { props?: PageOfASection; children?: { sectionProps?: PageOfASection }[] } } })
        .documentPart?.body;
    for (const section of [body?.props, ...(body?.children ?? []).map(block => block.sectionProps)]) {
        if (!section) continue;
        section.pageSize = { ...PAPER, ...named(section.pageSize, size => size > 0) };
        section.pageMargins = { ...MARGINS, ...named(section.pageMargins, () => true) };
    }
}

/** Those of a page's values that the file names and that can be meant; its orientation is a word and stays. */
function named(values: PageOfASection['pageSize'], holds: (length: number) => boolean): Record<string, string> {
    const kept: Record<string, string> = {};
    for (const [name, value] of Object.entries(values ?? {})) {
        if (value === null || value === undefined || value === 'NaNpt') continue;
        if (name === 'orientation' || holds(parseFloat(value))) kept[name] = value;
    }
    return kept;
}

function namesAddress(value: string): boolean {
    const named = value.match(/(?:url|image-set|src)\(\s*["']?[^"')]*/gi) ?? [];
    return named.some(one => !/^url\(\s*["']?(?:blob:|data:|#)/i.test(one));
}

/**
 * Goes through all the library read from the file and leaves of a symbol only a character's number, of a link only a
 * whole address it may lead to, as the browser opens it. The library writes both into the page as they stand.
 * Answers false when a page or another document stands inside the file.
 */
function plain(model: unknown): boolean {
    let isWhole = true;
    const parts = (model as { parts?: unknown }).parts;
    const seen = new Set<object>();
    const waiting: unknown[] = Array.isArray(parts) ? [...parts] : [];
    for (let next = waiting.pop(); next !== undefined || waiting.length > 0; next = waiting.pop()) {
        if (typeof next !== 'object' || next === null || seen.has(next)) continue;
        seen.add(next);
        const read = next as Record<string, unknown>;
        if (read['type'] === 'symbol' && !/^[0-9a-f]{1,6}$/i.test(String(read['char']))) read['char'] = 'FFFD';
        // By what the file says it holds: the library passes over one in a table without a word.
        if (String(read['type']).endsWith('/aFChunk')) isWhole = false;
        if (read['targetMode'] === 'External') read['target'] = wholeLink(String(read['target'])) ?? '';
        // What begins with an underscore is the library's own: the package, the parser, the file's XML.
        for (const [name, value] of Object.entries(read)) if (!name.startsWith('_')) waiting.push(value);
    }
    return isWhole;
}
