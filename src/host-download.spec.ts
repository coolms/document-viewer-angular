import { withoutViewerDownload } from './host-download';

describe('a host that offers the download itself shows the only download control', () => {
    const pdfDefault = {
        toolbar: { show: true, buttons: ['paging', 'zoom', 'find', 'print', 'download', 'rotate'] },
        sidebar: { show: true, defaultOpen: false },
        textLayer: true,
    };

    it('takes the viewer\'s own download button out of the toolbar, and nothing else', () => {
        expect(withoutViewerDownload(pdfDefault)).toEqual({
            toolbar: { show: true, buttons: ['paging', 'zoom', 'find', 'print', 'rotate'] },
            sidebar: { show: true, defaultOpen: false },
            textLayer: true,
        });
    });

    it('leaves the profile the server sent as it was', () => {
        withoutViewerDownload(pdfDefault);
        expect(pdfDefault.toolbar.buttons).toContain('download');
    });

    it('leaves a profile with no toolbar buttons, or no download among them, alone', () => {
        expect(withoutViewerDownload({ toolbar: { show: false } })).toEqual({ toolbar: { show: false } });
        expect(withoutViewerDownload({ toolbar: { buttons: ['paging'] } })).toEqual({ toolbar: { buttons: ['paging'] } });
        expect(withoutViewerDownload({})).toEqual({});
    });
});
