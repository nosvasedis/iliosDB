import React from 'react';

/** The Ilios sun on its dark tile, from the app's own files: it shows offline and before sign-in. */
export default function BrandMark({ size = 40, className = '' }: { size?: number; className?: string }) {
  return <img src="/icons/ilios-sun-v2/android-chrome-192x192.png" alt="Ilios" width={size} height={size} draggable={false} className={`shrink-0 select-none ${className}`} style={{ width: size, height: size }} />;
}
