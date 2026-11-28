import { useEffect, useState } from 'react';
import { User } from 'lucide-react';

interface AvatarImgProps {
  src?: string;
  name: string;
  sizeClass?: string;
}

export function AvatarImg({ src, name, sizeClass = 'w-10 h-10' }: AvatarImgProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (!src || failed) {
    return (
      <div
        className={`${sizeClass} rounded-full bg-slate-100 text-slate-400 border border-dashed border-slate-300 flex items-center justify-center shrink-0 select-none`}
        aria-label={`${name} — প্রোফাইল ছবি যুক্ত নেই`}
        title="প্রোফাইল ছবি যুক্ত নেই"
      >
        <User className="w-[46%] h-[46%] stroke-[1.75]" />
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
