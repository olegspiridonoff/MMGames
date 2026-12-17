import { useEffect, useRef } from 'react';

export type BgEffectType = 'none' | 'snow' | 'confetti' | 'stars' | 'notes';

interface Props {
  effect?: BgEffectType;
}

export default function BackgroundEffects({ effect = 'none' }: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (effect === 'none' || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animId: number;
    const resize = () => {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
    };
    resize();
    window.addEventListener('resize', resize);

    const colors = ['#f43f5e', '#3b82f6', '#eab308', '#22c55e', '#a855f7', '#ec4899'];
    const notesChars = ['♪', '♫', '♩', '♬'];
    const count = effect === 'stars' ? 90 : 65;

    const particles = Array.from({ length: count }, () => ({
      x: Math.random() * canvas.width,
      y: Math.random() * canvas.height,
      size: effect === 'snow' ? Math.random() * 4 + 2 : Math.random() * 8 + 4,
      speedY: effect === 'stars' ? (Math.random() - 0.5) * 0.4 : Math.random() * 1.8 + 0.7,
      speedX: (Math.random() - 0.5) * 1.2,
      color: colors[Math.floor(Math.random() * colors.length)],
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 0.08,
      alpha: Math.random() * 0.7 + 0.3,
      char: notesChars[Math.floor(Math.random() * notesChars.length)],
    }));

    const render = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      for (const p of particles) {
        p.x += p.speedX;
        p.y += p.speedY;
        p.angle += p.spin;

        if (p.y > canvas.height + 20) {
          p.y = -20;
          p.x = Math.random() * canvas.width;
        } else if (p.y < -20) {
          p.y = canvas.height + 20;
        }
        if (p.x > canvas.width + 20) p.x = -20;
        if (p.x < -20) p.x = canvas.width + 20;

        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.angle);

        if (effect === 'snow') {
          ctx.fillStyle = `rgba(255, 255, 255, ${p.alpha})`;
          ctx.beginPath();
          ctx.arc(0, 0, p.size, 0, Math.PI * 2);
          ctx.fill();
        } else if (effect === 'confetti') {
          ctx.fillStyle = p.color;
          ctx.fillRect(-p.size / 2, -p.size / 3, p.size, p.size * 0.6);
        } else if (effect === 'stars') {
          p.alpha += Math.sin(p.angle * 3) * 0.02;
          const a = Math.max(0.15, Math.min(1, p.alpha));
          ctx.fillStyle = `rgba(255, 245, 180, ${a})`;
          ctx.beginPath();
          ctx.arc(0, 0, p.size * 0.45, 0, Math.PI * 2);
          ctx.fill();
        } else if (effect === 'notes') {
          ctx.fillStyle = `rgba(255, 255, 255, ${p.alpha * 0.6})`;
          ctx.font = `${Math.round(p.size * 2.2)}px sans-serif`;
          ctx.fillText(p.char, 0, 0);
        }

        ctx.restore();
      }

      animId = requestAnimationFrame(render);
    };

    render();

    return () => {
      cancelAnimationFrame(animId);
      window.removeEventListener('resize', resize);
    };
  }, [effect]);

  if (effect === 'none') return null;

  return (
    <canvas
      ref={canvasRef}
      className="fixed inset-0 pointer-events-none z-0"
    />
  );
}
