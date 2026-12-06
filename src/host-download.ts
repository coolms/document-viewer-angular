/**
 * A viewer profile's config with the viewer's own download button taken out of its toolbar, for a host that offers
 * the download itself (the viewer dialog's Download): one download control on the screen, not two. Only a toolbar
 * `buttons` list naming `download` is touched; every other key, and the config passed in, are left as they are.
 */
export function withoutViewerDownload(config: Readonly<Record<string, unknown>>): Record<string, unknown> {
    const toolbar = config['toolbar'];
    if (toolbar === null || typeof toolbar !== 'object' || Array.isArray(toolbar)) return { ...config };
    const buttons = (toolbar as { buttons?: unknown }).buttons;
    if (!Array.isArray(buttons) || !buttons.includes('download')) return { ...config };
    return { ...config, toolbar: { ...toolbar, buttons: buttons.filter((b) => b !== 'download') } };
}
