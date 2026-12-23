import React from 'react';
import ReactDOM from 'react-dom';
import { X } from 'lucide-react';
import { useEscapeToClose } from '../../hooks/useEscapeToClose';
import { IconButton } from '../ui/kit';

/** Product photo over the whole screen. Closes with Escape or a click outside the photo. */
export default function PhotoZoom({ url, alt, onClose }: { url: string; alt: string; onClose: () => void }) {
    useEscapeToClose(onClose);
    return ReactDOM.createPortal(
        <div
            className="fixed inset-0 z-600 flex items-center justify-center bg-slate-950/90 animate-in fade-in duration-200"
            role="dialog"
            aria-modal="true"
            aria-label={`Φωτογραφία ${alt}`}
            onClick={(event) => { event.stopPropagation(); onClose(); }}
        >
            <IconButton
                icon={X}
                label="Κλείσιμο"
                size="lg"
                className="absolute right-4 top-4 bg-white/10 text-white hover:bg-white/20 hover:text-white"
                onClick={(event) => { event.stopPropagation(); onClose(); }}
            />
            <img src={url} alt={alt} className="max-h-[95vh] max-w-[95vw] rounded-2xl object-contain" onClick={(event) => event.stopPropagation()} />
        </div>,
        document.body,
    );
}
