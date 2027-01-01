import { MeshGradient } from "@paper-design/shaders-react";

/** A slow indigo, blue, cyan and rose flow with fine grain behind the home headline. */
export default function HeroShader({ paused }: { paused: boolean }) {
  return (
    <MeshGradient
      className="hero-shader"
      colors={["#1b1760", "#4a36d9", "#1d63ea", "#0e9bbd", "#d22574", "#6d28d9"]}
      distortion={0.9}
      swirl={0.4}
      grainMixer={0.1}
      grainOverlay={0.06}
      speed={paused ? 0 : 0.25}
      // the flow is soft, so it is drawn small and stretched to keep the GPU load low
      minPixelRatio={1}
      maxPixelCount={1280 * 720}
    />
  );
}
