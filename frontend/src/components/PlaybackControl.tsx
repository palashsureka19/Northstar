import { useEffect, useState } from "react";

type Props = {
  index: number;
  count: number;
  dates: string[];
  onChange: (index: number) => void;
  reducedMotion?: boolean;
};

export default function PlaybackControl({ index, count, dates, onChange, reducedMotion = false }: Props) {
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  useEffect(() => {
    if (!playing || count < 2) return;
    if (index >= count - 1) return;
    const timer = window.setTimeout(() => { onChange(index + 1); if (index + 1 === count - 1) setPlaying(false); }, (reducedMotion ? 1100 : 900) / speed);
    return () => window.clearTimeout(timer);
  }, [playing, index, count, onChange, speed, reducedMotion]);
  return (
    <div className="galaxy-playback" aria-label="Historical playback">
      <button type="button" onClick={() => { if (index === count - 1) onChange(0); setPlaying(!playing); }} disabled={count < 2} aria-label={playing ? "Pause history" : "Play history"}>{playing ? "Pause" : "Play"}</button>
      <button type="button" onClick={() => { setPlaying(false); onChange(Math.max(0, index - 1)); }} disabled={index === 0} aria-label="Previous window">Previous</button>
      <input aria-label="Historical window" type="range" min={0} max={Math.max(0, count - 1)} value={index} onChange={(event) => { setPlaying(false); onChange(Number(event.target.value)); }} aria-valuetext={`${dates[index] || "No date"}, window ${index + 1} of ${count}`} />
      <button type="button" onClick={() => { setPlaying(false); onChange(Math.min(count - 1, index + 1)); }} disabled={index === count - 1} aria-label="Next window">Next</button>
      <label>Speed <select value={speed} onChange={(event) => setSpeed(Number(event.target.value))}><option value={0.5}>0.5×</option><option value={1}>1×</option><option value={2}>2×</option></select></label>
    </div>
  );
}
