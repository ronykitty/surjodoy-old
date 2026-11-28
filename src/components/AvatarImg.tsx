import { useEffect, useState } from 'react';

interface AvatarImgProps {
  src?: string;
  name: string;
  sizeClass?: string;
}

export function AvatarImg({ src, name, sizeClass = 'w-10 h-10' }: AvatarImgProps) {
  const [failed, setFailed] = useState(false);
  const initial = (name || 'স').trim().charAt(0);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (!src || failed) {
    return (
      <div
        className={`${sizeClass} rounded-full bg-emerald-900/10 text-[#0B5D38] border border-emerald-900/15 flex items-center justify-center font-semibold shrink-0 select-none`}
        aria-label={name}
      >
        {initial}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={name}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`${sizeClass} rounded-full object-cover border border-slate-200 bg-slate-100 shrink-0`}
    />
  );
}
