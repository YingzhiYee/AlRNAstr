import { lazy, Suspense, useState } from "react";
import { HeroField } from "./HeroField";
import { reducedMotion } from "./rna/morph";

const HeroShader = lazy(() => import("./HeroShader"));

function canShade() {
  if (reducedMotion()) return false;
  const gl = document.createElement("canvas").getContext("webgl2");
  gl?.getExtension("WEBGL_lose_context")?.loseContext();
  return !!gl;
}

/** Without WebGL, or with reduced motion, the plain gradient of the style sheet stays. */
export function HeroBackdrop({ paused }: { paused: boolean }) {
  const [shade] = useState(canShade);
  return (
    <div className="hero-bg" aria-hidden="true">
      {shade && (
        <Suspense fallback={null}>
          <HeroShader paused={paused} />
        </Suspense>
      )}
      <div className="hero-scrim" />
      <HeroField paused={paused} />
    </div>
  );
}
