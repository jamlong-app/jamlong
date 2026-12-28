import { heatColors } from "@jamlong/renderer";
import type { HeatKind } from "./heat";
import { heatKinds } from "./heat";
import { set, useStudio } from "./store";
import { text } from "./strings";

const h = text.heat;

/** Chooses what the colours on the floor mean, and explains them. */
export function HeatPanel({ kind, most }: { kind: HeatKind; most: number }) {
  const { dark } = useStudio((s) => s.preferences);
  const colors = heatColors(dark).join(", ");
  return (
    <section className="panel heat" aria-label={h.title}>
      <div className="view-row">
        {heatKinds.map((it) => (
          <button
            key={it}
            type="button"
            className="button"
            aria-pressed={it === kind}
            onClick={() => set({ heat: it })}
          >
            {h.kinds[it]}
          </button>
        ))}
        <button
          type="button"
          className="button"
          aria-label={h.close}
          title={h.close}
          onClick={() => set({ heat: null })}
        >
          ×
        </button>
      </div>
      <p className="mute">{h.about[kind]}</p>
      {most > 0 ? (
        <div className="heat-scale">
          <span>{h.least[kind]}</span>
          <span
            className="grow"
            style={{ background: `linear-gradient(to right, ${colors})` }}
          />
          <span>{h.most[kind](most)}</span>
        </div>
      ) : (
        <p>{h.none}</p>
      )}
    </section>
  );
}
