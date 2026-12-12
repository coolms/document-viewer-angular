import { vi, type Mocked } from 'vitest';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { Store } from '@ngxs/store';
import { EscCoordinatorService, ToastService } from '@coolms/ui-angular';

import { FileDownloadService, vfsPathOfUrl } from './file-download.service';
import { ViewerModalComponent, type ViewerModalData } from './viewer-modal.component';

/**
 * A viewer's Download never links to a token-only VFS endpoint: the signed link is asked for with the
 * token, and the browser goes to the URL it answers. A file this user may not read answers 404 and says
 * so. A URL that is not a VFS file URL addressed by path stays a plain link.
 */
const SIGNED = '/api/v1/vfs/files/signed/n-1?u=1&k=download&e=2&s=abc';

describe('vfsPathOfUrl', () => {
    it('reads the path of a VFS file URL addressed by path', () => {
        expect(vfsPathOfUrl('/api/v1/vfs/files/preview?path=%2Fdocs%2Fa%20b.docx&disposition=inline'))
            .toBe('/docs/a b.docx');
    });

    it('is null for an address by id, a signed URL and a public path', () => {
        expect(vfsPathOfUrl('/api/v1/vfs/files/download?id=n-1&disposition=attachment')).toBeNull();
        expect(vfsPathOfUrl(SIGNED)).toBeNull();
        expect(vfsPathOfUrl('/media/images/public/a.png')).toBeNull();
        expect(vfsPathOfUrl('')).toBeNull();
    });
});

describe('FileDownloadService', () => {
    let http: HttpTestingController;
    let downloads: FileDownloadService;
    let toast: Mocked<ToastService>;
    let opened: string[];

    function configure(data?: ViewerModalData): void {
        toast = { error: vi.fn() } as unknown as Mocked<ToastService>;
        TestBed.configureTestingModule({
            imports: data ? [ViewerModalComponent] : [],
            providers: [
                provideHttpClient(),
                provideHttpClientTesting(),
                { provide: Store, useValue: { selectSnapshot: () => ({ apiBase: '/api/v1' }) } },
                { provide: ToastService, useValue: toast },
                { provide: EscCoordinatorService, useValue: { register: () => () => undefined } },
                ...(data ? [
                    { provide: DIALOG_DATA, useValue: data },
                    { provide: DialogRef, useValue: { close: () => undefined, disableClose: false } },
                ] : []),
            ],
        });
        if (data) {
            // The viewer inside is not under test: only the header's Download.
            TestBed.overrideComponent(ViewerModalComponent, {
                set: { imports: [], schemas: [NO_ERRORS_SCHEMA] },
            });
        }
        http = TestBed.inject(HttpTestingController);
        downloads = TestBed.inject(FileDownloadService);
        opened = [];
        vi.spyOn(downloads, 'open').mockImplementation((url: string) => { opened.push(url); });
    }

    afterEach(() => http.verify());

    it('asks for the download link of the path, then goes to the URL it answers', async () => {
        configure();
        const done = downloads.download('/docs/plan.pdf', 'plan.pdf');

        const req = http.expectOne(r => r.url === '/api/v1/vfs/files/download-link');
        expect(req.request.method).toBe('GET');
        expect(req.request.params.get('path')).toBe('/docs/plan.pdf');
        req.flush({ url: SIGNED });

        expect(await done).toBe(true);
        expect(opened).toEqual([SIGNED]);
        expect(toast.error).not.toHaveBeenCalled();
    });

    it('goes nowhere and says so when the file may not be read (404)', async () => {
        configure();
        const done = downloads.download('/home/someone/secret.pdf', 'secret.pdf');

        http.expectOne(r => r.url === '/api/v1/vfs/files/download-link')
            .flush({ detail: 'Not Found' }, { status: 404, statusText: 'Not Found' });

        expect(await done).toBe(false);
        expect(opened).toEqual([]);
        expect(toast.error).toHaveBeenCalledExactlyOnceWith("You don't have access to this file.", 'secret.pdf');
    });

    describe('the viewer modal Download', () => {
        function mount(data: ViewerModalData): HTMLElement {
            configure(data);
            const fixture = TestBed.createComponent(ViewerModalComponent);
            fixture.detectChanges();

            return fixture.nativeElement as HTMLElement;
        }

        it('downloads through the signed link of the host-given path', async () => {
            const el = mount({
                fileUrl: '/api/v1/vfs/files/download?id=n-1&disposition=inline',
                downloadUrl: '/api/v1/vfs/files/download?id=n-1&disposition=attachment',
                downloadPath: '/docs/report.docx',
                mimeType: 'application/x-none',
                filename: 'report.docx',
            });

            expect(el.querySelector('a[download]'), 'no plain link to a token-only URL').toBeNull();
            (el.querySelector('.cms-viewer-modal__download') as HTMLButtonElement).click();

            const req = http.expectOne(r => r.url === '/api/v1/vfs/files/download-link');
            expect(req.request.params.get('path')).toBe('/docs/report.docx');
            req.flush({ url: SIGNED });
            await new Promise(resolve => setTimeout(resolve));

            expect(opened).toEqual([SIGNED]);
        });

        it('keeps the plain link when no VFS path is known', () => {
            const el = mount({
                fileUrl: '/api/v1/email/attachments/a-1',
                mimeType: 'application/x-none',
                filename: 'note.txt',
            });

            expect(el.querySelector('.cms-viewer-modal__download')).toBeNull();
            expect(el.querySelector('.cms-viewer-modal__actions a')?.getAttribute('href'))
                .toBe('/api/v1/email/attachments/a-1');
        });
    });
});
