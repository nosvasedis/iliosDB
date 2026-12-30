import React, { useSyncExternalStore } from 'react';
import { ZoomIn } from 'lucide-react';
import ImageZoomLightbox, { type ZoomGalleryItem } from './ImageZoomLightbox';

/** One viewer for the whole app: any photo opens it, whatever row, card or window it stands in. */
let shown: { photo: ZoomGalleryItem & { imageUrl: string }; id: number } | null = null;
let opened = 0;
const listeners = new Set<() => void>();
const show = (next: typeof shown) => { shown = next; listeners.forEach((listener) => listener()); };
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };

export function openProductPhoto(photo: { sku: string; imageUrl?: string | null; label?: string }) {
    if (photo.imageUrl) show({ photo: { ...photo, imageUrl: photo.imageUrl }, id: ++opened });
}

/** True while a photo covers the screen, for work underneath that must wait. */
export function useProductPhotoOpen(): boolean {
    return useSyncExternalStore(subscribe, () => shown !== null, () => false);
}

/** Mounted once, next to the app. */
export function ProductPhotoViewer() {
    const current = useSyncExternalStore(subscribe, () => shown);
    return current ? <ImageZoomLightbox key={current.id} imageUrl={current.photo.imageUrl} sku={current.photo.sku} gallery={[current.photo]} onClose={() => show(null)} /> : null;
}

interface Props extends Omit<React.ImgHTMLAttributes<HTMLImageElement>, 'src' | 'onClick' | 'onKeyDown' | 'role'> {
    src: string;
    sku: string;
    /** Second line in the viewer, e.g. the category. */
    label?: string;
    /** The photo fills a tile that does something else when pressed: only a corner opens the viewer. */
    corner?: boolean;
}

/**
 * A product's photo, opened large when pressed. It may stand inside a row or a button with an
 * action of its own (so it is not a <button> itself): the press stays with the photo.
 */
export default function ProductPhoto({ src, sku, label, corner = false, alt = '', className = '', tabIndex = 0, ...rest }: Props) {
    const open = (event: React.SyntheticEvent) => {
        event.preventDefault();
        event.stopPropagation();
        openProductPhoto({ sku, imageUrl: src, label });
    };
    const control = {
        role: 'button',
        tabIndex,
        title: 'Μεγέθυνση φωτογραφίας',
        'aria-label': `Μεγέθυνση φωτογραφίας ${sku}`.trim(),
        onClick: open,
        onKeyDown: (event: React.KeyboardEvent) => { if (event.key === 'Enter' || event.key === ' ') open(event); },
        // Enter and Space also press the button around the photo when the key comes up.
        onKeyUp: (event: React.KeyboardEvent) => { if (event.key === ' ') event.preventDefault(); },
    };
    if (!corner) {
        return <img {...rest} {...control} src={src} alt={alt} className={`${className} cursor-zoom-in transition-[filter] hover:brightness-95 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-laurel-600`} />;
    }
    return (
        <span className="group/photo relative block h-full w-full">
            <img {...rest} src={src} alt={alt} className={className} />
            <span {...control} className="absolute bottom-1.5 right-1.5 grid h-9 w-9 cursor-zoom-in place-items-center rounded-full bg-ink/75 text-white opacity-0 outline-hidden transition-opacity after:absolute after:-inset-1 hover:bg-ink group-hover/photo:opacity-100 focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-gold-500 [@media(hover:none)]:opacity-100">
                <ZoomIn size={16} strokeWidth={2.5} aria-hidden />
            </span>
        </span>
    );
}
