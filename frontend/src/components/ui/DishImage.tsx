import React, {useEffect, useState} from 'react';
import {UtensilsCrossed} from 'lucide-react';

interface DishImageProps {
  src?: string;
  alt: string;
  className?: string;
  iconSizeClass?: string;
  disabled?: boolean;
}

function optimizeImageUrl(src: string): string {
  const trimmed = src.trim();
  // Serve responsive WebP/AVIF thumbnails directly from Cloudinary CDN
  if (trimmed.includes('res.cloudinary.com') && trimmed.includes('/upload/')) {
    if (!trimmed.includes('/upload/f_auto') && !trimmed.includes('/upload/q_auto')) {
      return trimmed.replace('/upload/', '/upload/f_auto,q_auto,w_480,c_limit/');
    }
    return trimmed;
  }
  if (trimmed.includes('images.unsplash.com') && trimmed.includes('w=800')) {
    return trimmed.replace('w=800&q=80', 'w=480&q=75&auto=format');
  }
  return trimmed;
}

/**
 * Shared master dish image renderer with automatic graceful fallback
 * if a URL is missing or fails to load.
 */
export const DishImage: React.FC<DishImageProps> = ({
  src,
  alt,
  className = 'h-24 w-full',
  iconSizeClass = 'h-5 w-5',
  disabled = false,
}) => {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (!src || failed) {
    return (
      <div
        aria-label={alt}
        className={`flex items-center justify-center bg-[#F5F6F8] text-[#9AA0A6] ${className}`}
      >
        <UtensilsCrossed className={iconSizeClass} />
      </div>
    );
  }

  return (
    <img
      src={optimizeImageUrl(src)}
      alt={alt}
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
      className={`object-cover ${disabled ? 'grayscale opacity-75' : ''} ${className}`}
    />
  );
};
