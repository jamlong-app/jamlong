import { useState } from "react";

interface Props {
  question: string;
  unit: string;
  min: number;
  max: number;
  step?: number;
  /** The mean of many runs and its 95% confidence interval, as computed. */
  mean: number;
  halfWidth: number;
  runs: number;
  /** Said with the answer. */
  explain: string;
}

/** A guess first, then the answer. What people predict, they remember. */
export function Predict(props: Props) {
  const { question, unit, min, max, step = 1, mean, halfWidth } = props;
  const [guess, setGuess] = useState((min + max) / 2);
  const [isOpen, setOpen] = useState(false);
  const number = (value: number) => `${Number(value.toFixed(1))} ${unit}`;
  const off = Math.abs(guess - mean);
  const verdict =
    off <= halfWidth
      ? "Your guess is right on it."
      : `Your guess is ${number(off)} too ${guess < mean ? "low" : "high"}.`;
  return (
    <section className="jl jl-predict not-content" aria-label="Make a guess">
      <label>
        <strong>{question}</strong>
        <input
          type="range"
          {...{ min, max, step }}
          value={guess}
          disabled={isOpen}
          aria-valuetext={number(guess)}
          onChange={(event) => setGuess(Number(event.target.value))}
        />
      </label>
      <p>
        Your guess: <strong>{number(guess)}</strong>
      </p>
      {!isOpen && (
        <button type="button" className="jl-main" onClick={() => setOpen(true)}>
          Show the answer
        </button>
      )}
      <div role="status">
        {isOpen && (
          <>
            <p>
              On average <strong>{number(mean)}</strong> over {props.runs}{" "}
              simulated days. The true average is very likely between{" "}
              {number(mean - halfWidth)} and {number(mean + halfWidth)}.{" "}
              {verdict}
            </p>
            <p>{props.explain}</p>
          </>
        )}
      </div>
    </section>
  );
}
