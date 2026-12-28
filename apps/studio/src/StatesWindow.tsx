import { lazy, Suspense } from "react";
import { useStudio } from "./store";

// Only those who draw states need the diagram.
const StatesEditor = lazy(() => import("./StatesEditor"));

export function StatesWindow() {
  const popup = useStudio((s) => s.popup);
  const types = useStudio((s) => s.root.model.entityTypes);
  if (popup?.type !== "states" || !types?.[popup.of]) return null;
  return (
    <Suspense fallback={null}>
      <StatesEditor key={popup.of} of={popup.of} picked={popup} />
    </Suspense>
  );
}
