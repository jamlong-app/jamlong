// What people expect of a model. The engine checks it; this keeps it in step
// with the model.

import type { TestsDocument } from "@jamlong/schema-types";
import type { Doc } from "./document";
import { namesOf } from "./subsystems";

/**
 * Follows objects that went into a subsystem or came out of one. Null if
 * nothing changes. A test of an object that is gone stays, and fails.
 */
export function followTests(doc: Doc): TestsDocument | null {
  const { tests: it } = doc;
  if (!it?.tests?.some(({ measure }) => measure.element)) return null;
  const names = Object.keys(namesOf(doc));
  const last = (id: string) => id.split("/").at(-1);
  let changes = false;
  const tests = it.tests.map((test) => {
    const { element } = test.measure;
    if (!element || names.includes(element)) return test;
    const moved = names.filter((id) => last(id) === last(element));
    // With several copies, nobody knows which one it was.
    if (moved.length !== 1 || !moved[0]) return test;
    changes = true;
    return { ...test, measure: { ...test.measure, element: moved[0] } };
  });
  return changes ? { ...it, tests } : null;
}
