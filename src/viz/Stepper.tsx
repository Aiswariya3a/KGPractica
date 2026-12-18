import { useEffect, useId, useState } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import { Button } from "../ui/components/Button";
import { Select } from "../ui/components/Select";

const SPEEDS = { slow: 1200, normal: 600, fast: 250 } as const;
type Speed = keyof typeof SPEEDS;

/**
 * Shared step viewer (ADR-0016, DESIGN §11): opens paused at step 1; step with buttons, arrow
 * keys, Home/End or the slider; Play at a chosen speed; the caption is announced politely.
 */
/*
 * Step buttons use aria-disabled, not disabled: a disabled button drops keyboard focus, which
 * would strand a keyboard user who just pressed End or reached the last step.
 */
export function Stepper({
  label,
  count,
  caption,
  children,
  guided = false,
}: {
  label: string;
  count: number;
  caption: (index: number) => string;
  children: (index: number) => ReactNode;
  guided?: boolean;
}) {
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<Speed>("normal");
  const sliderId = useId();
  const speedId = useId();
  const last = Math.max(0, count - 1);
  const go = (i: number) => setIndex(Math.min(Math.max(0, i), last));

  useEffect(() => {
    if (!playing) return;
    const timer = setTimeout(() => {
      const next = Math.min(index + 1, last);
      setIndex(next);
      if (next >= last) setPlaying(false);
    }, SPEEDS[speed]);
    return () => clearTimeout(timer);
  }, [playing, index, last, speed]);

  function onKeyDown(event: KeyboardEvent) {
    const target = event.target as HTMLElement;
    if (target.tagName === "INPUT" || target.tagName === "SELECT") return;
    const next =
      event.key === "ArrowRight"
        ? index + 1
        : event.key === "ArrowLeft"
          ? index - 1
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? last
              : null;
    if (next === null) return;
    event.preventDefault();
    setPlaying(false);
    go(next);
  }

  return (
    // The group takes arrow keys while focus is inside it (buttons, the view itself).
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <section
      className={`stepper${guided ? " stepper-guided" : ""}`}
      aria-label={label}
      onKeyDown={onKeyDown}
    >
      <div className="stepper-controls">
        <div className="stepper-transport" role="group" aria-label="Playback controls">
          <Button
            variant="ghost"
            onClick={() => (setPlaying(false), go(0))}
            aria-disabled={index === 0}
            aria-label="First step"
          >
            ⏮
          </Button>
          <Button
            variant="ghost"
            onClick={() => (setPlaying(false), go(index - 1))}
            aria-disabled={index === 0}
            aria-label="Previous step"
          >
            {guided ? "Previous" : "◀"}
          </Button>
          <Button
            variant={guided ? "secondary" : "primary"}
            onClick={() => {
              if (index >= last && !playing) return;
              setPlaying((p) => !p);
            }}
            aria-disabled={index >= last && !playing}
            aria-pressed={playing}
          >
            {playing ? "Pause" : "Play"}
          </Button>
          <Button
            variant={guided ? "primary" : "ghost"}
            onClick={() => (setPlaying(false), go(index + 1))}
            aria-disabled={index >= last}
            aria-label="Next step"
          >
            {guided ? "Next step" : "▶"}
          </Button>
          <Button
            variant="ghost"
            onClick={() => (setPlaying(false), go(last))}
            aria-disabled={index >= last}
            aria-label="Last step"
          >
            ⏭
          </Button>
        </div>
        <div className="stepper-timeline">
          <label htmlFor={sliderId} className="visually-hidden">
            Step
          </label>
          <input
            id={sliderId}
            type="range"
            min={0}
            max={last}
            value={index}
            aria-valuetext={`Step ${String(index + 1)} of ${String(count)}`}
            onChange={(e) => {
              setPlaying(false);
              go(Number(e.target.value));
            }}
          />
          <span className="muted">
            Step {index + 1} of {count}
          </span>
        </div>
        <label htmlFor={speedId} className="visually-hidden">
          Speed
        </label>
        <Select<Speed>
          id={speedId}
          value={speed}
          onChange={setSpeed}
          options={[
            { value: "slow", label: "Slow" },
            { value: "normal", label: "Normal" },
            { value: "fast", label: "Fast" },
          ]}
        />
      </div>
      <p className="stepper-caption" aria-live="polite">
        {caption(index)}
      </p>
      {children(index)}
    </section>
  );
}
