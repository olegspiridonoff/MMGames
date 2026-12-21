/**
 * QrCodeBox — автономная генерация QR-кода в SVG без внешних запросов.
 */

import { useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';

interface QrCodeBoxProps {
  url: string;
  title: string;
  subtitle?: string;
  badge?: string;
}

export default function QrCodeBox({ url, title, subtitle, badge }: QrCodeBoxProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    navigator.clipboard?.writeText(url).catch(() => {});
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="bg-white/10 backdrop-blur-md border border-white/15 rounded-2xl p-5 flex flex-col items-center text-center shadow-xl">
      <div className="text-base font-bold text-white">{title}</div>
      {subtitle && <div className="text-xs text-purple-200 mt-0.5">{subtitle}</div>}

      <div className="my-4 bg-white p-3 rounded-xl shadow-inner flex items-center justify-center">
        <QRCodeSVG
          value={url}
          size={176}
          level="M"
          bgColor="#ffffff"
          fgColor="#0f172a"
        />
      </div>

      {badge && (
        <div className="px-3 py-1 rounded-full bg-amber-400/20 border border-amber-300/40 text-amber-200 font-mono font-bold text-sm mb-2">
          {badge}
        </div>
      )}

      <button
        type="button"
        onClick={handleCopy}
        className="text-xs text-blue-300 hover:text-white underline truncate max-w-[230px]"
        title={url}
      >
        {copied ? '✅ Ссылка скопирована' : url}
      </button>
    </div>
  );
}
