import { formatScore } from "@/lib/ratings/score";
import { Award, CalendarDays, Star, Shapes } from "lucide-react";
import { useEffect, useRef } from "react";
import { getAvatarSrc, getInitials } from "@/components/ui/avatar";
import { MEDIA_TYPE_ICONS } from "@/components/ui/media-type-icons";
import type { ProfileCardData } from "./data";
import { paperTools } from "./paper";
import { loadImage, type CardSkinProps } from "./export";

export const defaultSkin = { id: "default", name: "Гикотека", Component: DefaultCard } as const;

const ink = "#231f1b";
const label = "400 36px Inter";
const bold = "700 39px Inter";
const display = "600 60px Inter";
const caption = "500 44px Inter";
const number = new Intl.NumberFormat("ru-RU");

function DefaultCard({ data, onRender }: CardSkinProps) {
  const icons = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const controller = new AbortController();
    const sources = Array.from(icons.current!.querySelectorAll("svg"), svg =>
      "data:image/svg+xml;charset=utf-8," + encodeURIComponent(new XMLSerializer().serializeToString(svg)));
    onRender(draw(data, sources, controller.signal), controller.signal);
    return () => controller.abort();
  }, [data, onRender]);

  return (
    <div hidden ref={icons}>
      <Award size={144} color={ink} strokeWidth={1.4} />
      <Star size={64} color={ink} strokeWidth={1.7} />
      <CalendarDays size={64} color={ink} strokeWidth={1.7} />
      {data.media.map(({ code }) => {
        const Icon = MEDIA_TYPE_ICONS[code] ?? Shapes;
        return <Icon key={code} size={84} color={ink} strokeWidth={1.7} />;
      })}
    </div>
  );
}

async function draw(data: ProfileCardData, icons: string[], signal: AbortSignal) {
  const { media, achievements } = data;
  const [logo, avatar, badges, [fallback, star, calendar, ...symbols]] = await Promise.all([
    loadImage("/site-logo.png", signal),
    loadImage(data.avatarObjectKey ? getAvatarSrc(data.avatarObjectKey) : null, signal),
    Promise.all(achievements.map(item => loadImage(item.imageUrl, signal))),
    Promise.all(icons.map(src => loadImage(src, signal))),
    Promise.allSettled([label, bold, display, caption].map(font => document.fonts.load(font, "Гикотека 123"))),
  ]);
  signal.throwIfAborted();
  const canvas = document.createElement("canvas");
  canvas.width = 1080;
  canvas.height = 1920;
  const ctx = canvas.getContext("2d");
  if (!ctx || !logo) throw new Error("Не удалось подготовить карточку.");
  const center = canvas.width / 2;
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";

  const paper = paperTools(ctx);
  const text = (value: string, x: number, y: number, width: number, font = label) => {
    ctx.fillStyle = ink;
    ctx.font = font;
    const size = Number(font.match(/(\d+)px/)?.[1]);
    const scale = Math.min(1, width / Math.max(1, ctx.measureText(value).width));
    ctx.font = font.replace(/\d+px/, Math.max(29, Math.floor(size * scale)) + "px");
    if (ctx.measureText(value).width > width) {
      const chars = Array.from(value);
      while (chars.length && ctx.measureText(chars.join("") + "…").width > width) chars.pop();
      value = chars.join("") + "…";
    }
    ctx.fillText(value, x, y);
  };
  const line = (x: number, y: number, end: number, offset = 0) => {
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo((x + end) / 2, y + 4, end, y + offset);
    ctx.strokeStyle = "#79553285";
    ctx.lineWidth = 2.5;
    ctx.stroke();
  };

  ctx.fillStyle = ink;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  paper(34, 46, 1012, 1844, "#dcb685", 1.4);
  paper(24, 30, 1032, 1838, "#f5dfbd", 1.2);
  // Fold the corners over the second sheet.
  for (const bottom of [false, true]) {
    ctx.save();
    ctx.translate(bottom ? 1055 : 25, bottom ? 1867 : 31);
    if (bottom) ctx.rotate(Math.PI);
    const fold = ctx.createLinearGradient(22, 22, 63, 63);
    fold.addColorStop(0, "#bc8958");
    fold.addColorStop(0.7, "#f7e5cd");
    fold.addColorStop(1, "#d4ab7f");
    ctx.fillStyle = fold;
    ctx.shadowColor = "#57301180";
    ctx.shadowBlur = 12;
    ctx.shadowOffsetY = 6;
    ctx.beginPath();
    ctx.moveTo(2, 101);
    ctx.lineTo(110, 0);
    ctx.quadraticCurveTo(89, 39, 93, 79);
    ctx.lineTo(78, 88);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  ctx.drawImage(logo, 126, 72, 140, 167);
  text(data.site, 630, 156, 680, "500 54px Inter");
  line(46, 282, 1038, -9);

  const hasAwards = achievements.length > 0;
  const mid = hasAwards ? 639 : 854;
  const strip = hasAwards ? 1004 : 1460;
  const photoSize = hasAwards ? 356 : 430;
  ctx.save();
  ctx.translate(media.length ? (hasAwards ? 277 : 306) : center, mid);
  ctx.rotate(-0.102);
  const left = -photoSize / 2;
  const top = left - 44;
  paper(left - 24, top - 24, photoSize + 48, photoSize + 140, "#fff9ec", 0.24);
  if (avatar) {
    const side = Math.min(avatar.naturalWidth, avatar.naturalHeight);
    ctx.drawImage(avatar, (avatar.naturalWidth - side) / 2, (avatar.naturalHeight - side) / 2,
      side, side, left, top, photoSize, photoSize);
  } else {
    ctx.fillStyle = "#43382d";
    ctx.fillRect(left, top, photoSize, photoSize);
    ctx.fillStyle = "#ffefd2";
    ctx.font = "700 132px Inter";
    ctx.fillText(getInitials(data.name), 0, -44, photoSize - 25);
  }
  text(data.name, 0, top + photoSize + 57, photoSize, caption);
  ctx.translate(-35, top - 22);
  ctx.rotate(-0.23);
  ctx.globalAlpha = 0.73;
  paper(-100, -34, 200, 68, "#dfaa55", 0.75);
  ctx.restore();

  if (media.length) {
    const x = hasAwards ? 542 : 600;
    text("ОЦЕНЕНО ЗАПИСЕЙ", (x + 992) / 2, mid - 230, 990 - x, bold);
    const step = 480 / media.length;
    media.forEach((item, index) => {
      const y = mid - 175 + (index + 0.5) * step;
      const icon = symbols[index];
      if (icon) ctx.drawImage(icon, x, y - 42, 84, 84);
      const width = 990 - x - 115;
      const count = number.format(item.count);
      ctx.font = display;
      const countWidth = ctx.measureText(count).width;
      ctx.textAlign = "left";
      if (countWidth < width * 0.56) {
        text(count, x + 110, y, countWidth + 2, display);
        text(item.name, x + 135 + countWidth, y + 6, width - countWidth - 25);
      } else {
        text(count, x + 110, y - 23, width, display);
        text(item.name, x + 110, y + 39, width);
      }
      ctx.textAlign = "center";
      if (index + 1 < media.length) line(x, y + step / 2, 994, -5);
    });
  }

  paper(29, strip, 1022, 184, "#fff4e3", 1);
  ctx.fillStyle = "#564332";
  ctx.fillRect(539, strip + 32, 3, 120);
  const statistic = (x: number, icon: HTMLImageElement | null, lines: string[], value: string) => {
    if (icon) ctx.drawImage(icon, x, strip + 60, 64, 64);
    lines.forEach((line, i) => text(line, x + 262, strip + 49 + (i - (lines.length - 1) / 2) * 38, 378));
    text(value, x + 262, strip + 132, 352, display);
  };
  statistic(72, star, ["Средняя оценка"], formatScore(data.averageScore));
  statistic(587, calendar, ["Самое изученное", "десятилетие"], data.decade === null ? "—" : `${data.decade}-е`);

  if (hasAwards) {
    text("Лучшие ачивки", center, 1246, 920, "600 56px Inter");
    const width = 960 / achievements.length;
    achievements.forEach((award, index) => {
      const x = 60 + (index + 0.5) * width;
      ctx.beginPath();
      ctx.roundRect(x - width / 2 + 9, 1300, width - 18, 490, 34);
      ctx.strokeStyle = "#644c36";
      ctx.lineWidth = 3;
      ctx.setLineDash([11, 7]);
      ctx.stroke();
      ctx.setLineDash([]);
      const badge = badges[index] ?? fallback;
      if (badge) ctx.drawImage(badge, x - 102, 1312, 204, 204);
      const words = award.name.split(/\s+/);
      const max = width - 48;
      ctx.font = bold;
      if (words.length > 1 && ctx.measureText(award.name).width > max) {
        let split = 1;
        let bestWidth = Infinity;
        for (let i = 1; i < words.length; i++) {
          const longest = Math.max(ctx.measureText(words.slice(0, i).join(" ")).width,
            ctx.measureText(words.slice(i).join(" ")).width);
          if (longest < bestWidth) {
            bestWidth = longest;
            split = i;
          }
        }
        text(words.slice(0, split).join(" "), x, 1540, max, bold);
        text(words.slice(split).join(" "), x, 1583, max, bold);
      } else {
        text(award.name, x, 1562, max, bold);
      }
      if (!award.description?.trim()) return;
      const font = "400 30px Inter";
      ctx.font = font;
      const lines: string[] = [];
      for (const word of award.description.trim().split(/\s+/)) {
        const last = lines.length - 1;
        const next = last < 0 ? word : lines[last] + " " + word;
        if (last < 0 || ctx.measureText(next).width > max) {
          if (lines.length === 5) {
            lines[last] += "…";
            break;
          }
          lines.push(word);
        } else {
          lines[last] = next;
        }
      }
      lines.forEach((line, i) => text(line, x, 1624 + i * 34, max, font));
    });
  }
  return canvas;
}
