import { cn } from "@/lib/utils";

/** Anel de progresso. O número no centro é o %, o anel enche até 100% (acima disso, fica cheio e verde). */
export function ProgressRing({ pct, size = 72, label, className }: { pct: number; size?: number; label: string; className?: string }) {
  const r = (size - 8) / 2;
  const c = 2 * Math.PI * r;
  const shown = Math.max(0, Math.min(100, pct));
  const tone = pct >= 100 ? "stroke-emerald-500" : pct >= 70 ? "stroke-amber-500" : "stroke-red-500";
  return (
    <div className={cn("relative inline-flex items-center justify-center", className)} style={{ width: size, height: size }} role="img" aria-label={`${label}: ${Math.round(pct)}% da meta`}>
      <svg width={size} height={size} className="-rotate-90" aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={6} className="stroke-muted" />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={6} strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - shown / 100)}
          className={cn(tone, "transition-[stroke-dashoffset] duration-700 motion-reduce:transition-none")} />
      </svg>
      <span className="absolute text-xs font-bold tabular-nums">{Math.round(pct)}%</span>
    </div>
  );
}
