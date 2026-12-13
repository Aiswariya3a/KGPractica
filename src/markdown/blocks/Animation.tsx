import { useEffect, useId, useRef, useState } from "react";
import { assetUrl, resolveCoursePath } from "../../content/assetUrl";
import { Button } from "../../ui/components/Button";
import { useLessonContext } from "../context";
import { Unsupported } from "./Unsupported";

function prefersReducedMotion(): boolean {
  return (
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

interface Player {
  play(): void;
  pause(): void;
  setFrame(frame: number): void;
  destroy(): void;
  readonly totalFrames: number;
  addEventListener(type: "load" | "complete", listener: () => void): void;
}

async function createPlayer(
  canvas: HTMLCanvasElement,
  data: ArrayBuffer | string,
  loop: boolean,
): Promise<Player> {
  const [{ DotLottie }, { default: wasmUrl }] = await Promise.all([
    import("@lottiefiles/dotlottie-web"),
    import("@lottiefiles/dotlottie-web/dotlottie-player.wasm?url"),
  ]);
  // Bundled WASM only; never the library's CDN fallback.
  DotLottie.setWasmUrl(wasmUrl);
  return new DotLottie({ canvas, data, autoplay: false, loop }) as unknown as Player;
}

/** Lottie animation: first frame + play button; a frame slider under reduced motion (ADR-0017). */
export function Animation({ src, alt, loop }: { src: string; alt: string; loop: boolean }) {
  const { contentId } = useLessonContext();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const playerRef = useRef<Player | null>(null);
  const [frames, setFrames] = useState(0);
  const [frame, setFrame] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [failed, setFailed] = useState(false);
  const reduced = prefersReducedMotion();
  const sliderId = useId();
  const path = resolveCoursePath(src);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !path) return;
    let cancelled = false;
    const url = assetUrl(contentId, path);
    fetch(url)
      .then((r): Promise<string | ArrayBuffer> => {
        if (!r.ok) throw new Error(String(r.status));
        return path.endsWith(".json") ? r.text() : r.arrayBuffer();
      })
      .then((data) => createPlayer(canvas, data, loop))
      .then((player) => {
        if (cancelled) return player.destroy();
        playerRef.current = player;
        player.addEventListener("load", () => setFrames(player.totalFrames));
        player.addEventListener("complete", () => setPlaying(false));
      })
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
      playerRef.current?.destroy();
      playerRef.current = null;
    };
  }, [contentId, path, loop]);

  if (!path || failed) {
    return <Unsupported what="This animation" detail={`Description: ${alt}`} />;
  }
  return (
    <figure className="lesson-figure animation">
      <canvas ref={canvasRef} width={480} height={270} role="img" aria-label={alt} />
      <figcaption>{alt}</figcaption>
      {reduced ? (
        <div className="field">
          <label htmlFor={sliderId}>Step through the animation</label>
          <input
            id={sliderId}
            type="range"
            min={0}
            max={Math.max(0, frames - 1)}
            value={frame}
            disabled={frames === 0}
            onChange={(e) => {
              const next = Number(e.target.value);
              setFrame(next);
              playerRef.current?.setFrame(next);
            }}
          />
        </div>
      ) : (
        <Button
          onClick={() => {
            if (playing) playerRef.current?.pause();
            else playerRef.current?.play();
            setPlaying(!playing);
          }}
          aria-pressed={playing}
        >
          {playing ? "Pause animation" : "Play animation"}
        </Button>
      )}
    </figure>
  );
}
