import { wholeLink } from '@coolms/ui-client';

/** The library that draws a Word file, as far as it is used here. */
export interface WordFileLibrary {
    parseAsync(file: Blob, options?: object): Promise<unknown>;
    renderDocument(model: unknown, into: HTMLElement, styles?: HTMLElement, options?: object): Promise<unknown>;
}

const OPTIONS = {
    className: 'cms-docx-content',
    inWrapper: true,
    ignoreWidth: false,
    ignoreHeight: false,
    // An HTML page inside the file is not part of its text as Word saves it, and is not drawn.
    renderAltChunks: false,
};

/** Draws a Word file: its text, its look, its pictures, and links that lead to a page, a mail address or a number. */
export async function drawWordFile(library: WordFileLibrary, file: Blob, into: HTMLElement): Promise<void> {
    const model = await library.parseAsync(file, OPTIONS);
    plain(model);
    await library.renderDocument(model, into, undefined, OPTIONS);
    for (const link of into.querySelectorAll('a[href=""]')) link.removeAttribute('href');
}

/**
 * Goes through all the library read from the file and leaves of a symbol only a character's number, of a link only a
 * whole address it may lead to, as the browser opens it. The library writes both into the page as they stand.
 */
function plain(model: unknown): void {
    const parts = (model as { parts?: unknown }).parts;
    const seen = new Set<object>();
    const waiting: unknown[] = Array.isArray(parts) ? [...parts] : [];
    for (let next = waiting.pop(); next !== undefined || waiting.length > 0; next = waiting.pop()) {
        if (typeof next !== 'object' || next === null || seen.has(next)) continue;
        seen.add(next);
        const read = next as Record<string, unknown>;
        if (read['type'] === 'symbol' && !/^[0-9a-f]{1,6}$/i.test(String(read['char']))) read['char'] = 'FFFD';
        if (read['targetMode'] === 'External') read['target'] = wholeLink(String(read['target'])) ?? '';
        // What begins with an underscore is the library's own: the package, the parser, the file's XML.
        for (const [name, value] of Object.entries(read)) if (!name.startsWith('_')) waiting.push(value);
    }
}
