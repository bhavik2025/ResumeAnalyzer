'use client';

interface ScoreRingProps {
  score: number;      // 0–100
  size?: number;      // px
  strokeWidth?: number;
}

export function ScoreRing({ score, size = 80, strokeWidth = 7 }: ScoreRingProps) {
  const r = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * r;
  const offset = circumference - (score / 100) * circumference;

  const color =
    score >= 75 ? '#22c55e'   // green
    : score >= 50 ? '#f59e0b' // amber
    : '#ef4444';               // red

  return (
    <div className="relative flex-shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} style={{ transform: 'rotate(-90deg)' }}>
        {/* Track */}
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="#f3f4f6"
          strokeWidth={strokeWidth}
        />
        {/* Progress */}
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={strokeWidth}
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          strokeLinecap="round"
          style={{ transition: 'stroke-dashoffset 0.8s ease' }}
        />
      </svg>
      {/* Score label */}
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="font-bold leading-none" style={{ fontSize: size * 0.26, color }}>
          {score}
        </span>
        <span className="text-gray-400 leading-none" style={{ fontSize: size * 0.14 }}>
          /100
        </span>
      </div>
    </div>
  );
}
