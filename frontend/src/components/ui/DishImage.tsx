import React, {useEffect, useState} from 'react';
import {UtensilsCrossed} from 'lucide-react';

interface DishImageProps {
  src?: string;
  alt: string;
  className?: string;
  iconSizeClass?: string;
  disabled?: boolean;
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
      src={src}
      alt={alt}
      loading="lazy"
      onError={() => setFailed(true)}
      className={`object-cover ${disabled ? 'grayscale opacity-75' : ''} ${className}`}
    />
  );
};
