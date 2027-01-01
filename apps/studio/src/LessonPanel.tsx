import { type Lesson, lessons } from "@jamlong/learn";
import { useEffect, useState } from "react";
import {
  checkStep,
  leaveLesson,
  lessonHere,
  lessonOf,
  nextStep,
  perform,
  startLesson,
} from "./lesson";
import { prefer, useStudio } from "./store";
import { text } from "./strings";

const t = text.lesson;

/**
 * A lesson beside the floor: what to do next, and whether it is done. While the
 * experiment covers the floor, it is in there.
 */
export function LessonPanel({ inExperiment = false }) {
  const state = useStudio();
  const progress = lessonHere(state);
  const lesson = lessonOf(progress);
  useEffect(checkStep, [
    ...[state.doc, state.root, state.frame, state.runs],
    ...[state.experiment, progress],
  ]);
  if (!progress || !lesson) return null;
  if (inExperiment !== (state.popup?.type === "experiment")) return null;
  const { steps, title } = lesson;
  return (
    <section className="panel lesson" aria-label={t.label}>
      <div className="panel-head">
        <strong className="cut grow">{title}</strong>
        <button
          type="button"
          className="button"
          aria-label={t.leave}
          title={t.leave}
          onClick={leaveLesson}
        >
          ×
        </button>
      </div>
      <div className="lesson-body">
        {progress.step < steps.length ? (
          <LessonStep key={progress.step} lesson={lesson} />
        ) : (
          <LessonEnd lesson={lesson} />
        )}
      </div>
    </section>
  );
}

function LessonStep({ lesson }: { lesson: Lesson }) {
  const progress = useStudio((s) => s.preferences.lesson);
  const [hint, setHint] = useState(false);
  const step = lesson.steps[progress?.step ?? 0];
  if (!progress || !step) return null;
  const { done, answer } = progress;
  const { question } = step;
  const chosen = answer === null ? undefined : question?.options[answer];
  const point = !done && step.point;
  return (
    <>
      {point && (
        // Rings what the step is about, wherever it is and once it appears.
        <style>{`[data-tour="${point}"], #setting-${point} {
          outline: 3px solid var(--accent); outline-offset: 2px; }`}</style>
      )}
      <p className="mute">{t.step(progress.step + 1, lesson.steps.length)}</p>
      <h2>{step.title}</h2>
      {step.say.map((line) => (
        <p key={line}>{line}</p>
      ))}
      {question && (
        <fieldset disabled={answer !== null}>
          <legend>{question.ask}</legend>
          {question.options.map((option, i) => (
            <button
              key={option.text}
              type="button"
              className="button soft option"
              aria-pressed={answer === i}
              onClick={() => prefer({ lesson: { ...progress, answer: i } })}
            >
              {option.text}
            </button>
          ))}
        </fieldset>
      )}
      {!done && !question && (
        <>
          {hint && step.hint && <p className="lesson-why">{step.hint}</p>}
          <div className="lesson-buttons">
            {step.hint && !hint && (
              <button
                type="button"
                className="button soft"
                onClick={() => setHint(true)}
              >
                {t.hint}
              </button>
            )}
            <button
              type="button"
              className="button"
              onClick={() => perform(step.solve)}
            >
              {t.solve}
            </button>
          </div>
        </>
      )}
      <div role="status">
        {done && (
          <div className="lesson-why">
            {!question && <strong>{t.done}</strong>}
            {chosen && <p>{chosen.why}</p>}
            {step.why?.map((line) => (
              <p key={line}>{line}</p>
            ))}
          </div>
        )}
      </div>
      {done && (
        <button type="button" className="button main" onClick={nextStep}>
          {t.next}
        </button>
      )}
    </>
  );
}

function LessonEnd({ lesson }: { lesson: Lesson }) {
  const next = lessons[lessons.indexOf(lesson) + 1];
  return (
    <>
      <h2>{t.finished}</h2>
      <ul>
        {lesson.learned.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      {next && (
        <button
          type="button"
          className="button main"
          onClick={() => startLesson(next)}
        >
          {t.start(next.title)}
        </button>
      )}
      <button type="button" className="button soft" onClick={leaveLesson}>
        {t.close}
      </button>
    </>
  );
}
