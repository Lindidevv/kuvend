import { memo, useEffect, useRef } from "react";
import { mountScene, scene } from "./scene";

// The room: a living painting of a rooftop terrace over an old town, with the three agents as its lanterns.
// The scene itself is plain DOM + WebGL (see scene.ts); this only mounts it and tells it when a chat is open.
export const Backdrop = memo(function Backdrop({ dim = false }: { dim?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => (ref.current ? mountScene(ref.current) : undefined), []);
  useEffect(() => scene.set({ dim }), [dim]);
  return <div ref={ref} aria-hidden />;
});
