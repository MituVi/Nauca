import React, { useEffect, useRef, useState } from 'react';
import { Award, Check, Copy, Download, X } from 'lucide-react';
import { formatDuration } from '../engine/learnEngine';
import { UiLanguage } from '../types';
import { t, TranslationKey } from '../i18n/translations';

interface CertificateModalProps {
  isOpen: boolean;
  onClose: () => void;
  userName: string;
  setTitle: string;
  modeLabel: string;
  modeEnLabel?: string;
  cardsMastered: number;
  elapsedMs: number;
  accuracyPercent: number;
  uiLanguage: UiLanguage;
}

function bilingual(lang: UiLanguage, key: TranslationKey, vars?: Record<string, string | number>): string {
  const local = t(lang, key, vars);
  if (lang === 'en') return local;
  const eng = t('en', key, vars);
  return local === eng ? local : `${local} / ${eng}`;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export const CertificateModal: React.FC<CertificateModalProps> = ({
  isOpen,
  onClose,
  userName,
  setTitle,
  modeLabel,
  modeEnLabel,
  cardsMastered,
  elapsedMs,
  accuracyPercent,
  uiLanguage,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [copied, setCopied] = useState(false);

  const dateStr = new Date().toLocaleDateString(uiLanguage === 'en' ? 'en-US' : 'pl-PL');

  useEffect(() => {
    if (!isOpen || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;

    // Deep atmospheric dark gradient
    const bg = ctx.createLinearGradient(0, 0, w, h);
    bg.addColorStop(0, '#07061f');
    bg.addColorStop(0.55, '#12153d');
    bg.addColorStop(1, '#1a1f52');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Soft radial aura behind center
    const glow = ctx.createRadialGradient(w / 2, 165, 20, w / 2, 165, 360);
    glow.addColorStop(0, 'rgba(66, 85, 255, 0.24)');
    glow.addColorStop(0.6, 'rgba(139, 92, 246, 0.08)');
    glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);

    // Outer & inner frames
    ctx.strokeStyle = 'rgba(66, 85, 255, 0.75)';
    ctx.lineWidth = 3;
    drawRoundedRect(ctx, 18, 18, w - 36, h - 36, 18);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 205, 31, 0.42)';
    ctx.lineWidth = 1.25;
    drawRoundedRect(ctx, 28, 28, w - 56, h - 56, 12);
    ctx.stroke();

    // Decorative corner dots
    const corners = [
      [42, 42],
      [w - 42, 42],
      [42, h - 42],
      [w - 42, h - 42],
    ];
    for (const [cx, cy] of corners) {
      ctx.fillStyle = '#ffcd1f';
      ctx.beginPath();
      ctx.arc(cx, cy, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Top seal / brand pill
    ctx.fillStyle = 'rgba(66, 85, 255, 0.2)';
    drawRoundedRect(ctx, w / 2 - 220, 48, 440, 34, 17);
    ctx.fill();
    ctx.strokeStyle = 'rgba(168, 177, 255, 0.4)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = '#c4cbff';
    ctx.font = 'bold 13px "Plus Jakarta Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`NAUCA  •  ${bilingual(uiLanguage, 'diplomaTitle').toUpperCase()}`, w / 2, 70);

    // Learner label + Name
    ctx.fillStyle = '#8b95bd';
    ctx.font = '600 13px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(bilingual(uiLanguage, 'diplomaLearner'), w / 2, 114);

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 42px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(userName, w / 2, 160);

    // Gold divider line
    const divGrad = ctx.createLinearGradient(w / 2 - 140, 0, w / 2 + 140, 0);
    divGrad.addColorStop(0, 'rgba(255,205,31,0)');
    divGrad.addColorStop(0.5, 'rgba(255,205,31,0.85)');
    divGrad.addColorStop(1, 'rgba(255,205,31,0)');
    ctx.strokeStyle = divGrad;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(w / 2 - 150, 178);
    ctx.lineTo(w / 2 + 150, 178);
    ctx.stroke();

    // Set title
    ctx.fillStyle = '#dce1ff';
    ctx.font = '600 21px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(setTitle, w / 2, 214);

    // 4 Stat cards
    const modeCombined =
      uiLanguage === 'en' || !modeEnLabel || modeLabel === modeEnLabel
        ? modeLabel
        : `${modeLabel} / ${modeEnLabel}`;

    const stats = [
      { label: bilingual(uiLanguage, 'diplomaCards'), value: String(cardsMastered), color: '#23b26d' },
      { label: bilingual(uiLanguage, 'diplomaMode'), value: modeCombined, color: '#a8b1ff' },
      { label: bilingual(uiLanguage, 'diplomaTime'), value: formatDuration(elapsedMs), color: '#38bdf8' },
      { label: bilingual(uiLanguage, 'diplomaAccuracy'), value: `${accuracyPercent}%`, color: '#ffcd1f' },
    ];

    const boxW = 172;
    const gap = 14;
    const startX = (w - (stats.length * boxW + (stats.length - 1) * gap)) / 2;

    stats.forEach((st, idx) => {
      const x = startX + idx * (boxW + gap);
      const y = 248;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.05)';
      drawRoundedRect(ctx, x, y, boxW, 92, 12);
      ctx.fill();
      ctx.strokeStyle = 'rgba(168, 177, 255, 0.22)';
      ctx.lineWidth = 1.2;
      ctx.stroke();

      ctx.fillStyle = st.color;
      ctx.font = st.value.length > 12 ? 'bold 17px "Plus Jakarta Sans", sans-serif' : 'bold 24px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(st.value, x + boxW / 2, y + 44);

      ctx.fillStyle = '#9aa4cc';
      ctx.font = '600 11.5px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(st.label, x + boxW / 2, y + 72);
    });

    // Clear bilingual footer tags (no cryptic codes!)
    const earnedBadges: string[] = [];
    if (accuracyPercent === 100) earnedBadges.push(bilingual(uiLanguage, 'diplomaBadgePerfect'));
    if (cardsMastered >= 15) {
      earnedBadges.push(bilingual(uiLanguage, 'diplomaBadgeLargeSet', { count: cardsMastered }));
    }
    if (elapsedMs > 0 && elapsedMs <= 120000) {
      earnedBadges.push(bilingual(uiLanguage, 'diplomaBadgeFast'));
    }
    earnedBadges.push(dateStr);

    ctx.fillStyle = '#ffd966';
    ctx.font = '600 13.5px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(earnedBadges.join('   •   '), w / 2, 396);
  }, [isOpen, userName, setTitle, modeLabel, modeEnLabel, cardsMastered, elapsedMs, accuracyPercent, uiLanguage, dateStr]);

  if (!isOpen) return null;

  const handleDownload = () => {
    if (!canvasRef.current) return;
    const link = document.createElement('a');
    link.download = `nauca-${setTitle.toLowerCase().replace(/[^a-z0-9]+/gi, '-')}.png`;
    link.href = canvasRef.current.toDataURL('image/png');
    link.click();
  };

  const handleCopy = () => {
    const summary = `Nauca - ${setTitle} | ${userName} | ${modeLabel} | ${cardsMastered} | ${formatDuration(elapsedMs)} | ${accuracyPercent}% | ${dateStr}`;
    if (navigator.clipboard) {
      navigator.clipboard
        .writeText(summary)
        .then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 1800);
        })
        .catch(() => {});
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel animate-in" style={{ maxWidth: 840 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Award size={20} color="#ffcd1f" />
            <h2 style={{ margin: 0, fontSize: '1.15rem' }}>{bilingual(uiLanguage, 'diplomaTitle')}</h2>
          </div>
          <button className="btn-icon" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div className="modal-body" style={{ alignItems: 'center' }}>
          <canvas
            ref={canvasRef}
            width={800}
            height={440}
            style={{
              width: '100%',
              height: 'auto',
              borderRadius: 'var(--radius-md)',
              border: '1px solid var(--border-subtle)',
            }}
          />
        </div>

        <div className="modal-footer">
          <button type="button" className="btn btn-secondary" onClick={handleCopy}>
            {copied ? <Check size={16} color="var(--success)" /> : <Copy size={16} />}
            {copied ? t(uiLanguage, 'copied') : t(uiLanguage, 'copyResult')}
          </button>
          <button type="button" className="btn btn-primary" onClick={handleDownload}>
            <Download size={16} /> {t(uiLanguage, 'downloadPng')}
          </button>
        </div>
      </div>
    </div>
  );
};
