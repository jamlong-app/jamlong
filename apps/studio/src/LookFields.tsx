import { lookOf } from "@jamlong/document";
import { starterModels } from "@jamlong/renderer";
import { useMemo } from "react";
import { ChoiceField, SettingRow } from "./DetailsPanel";
import {
  changeDetail,
  chooseLook,
  countIn,
  details,
  originalOf,
  pickOwnLook,
  turnLook,
} from "./look";
import { useStudio } from "./store";
import { text } from "./strings";

const l = text.look;

/** What an object looks like: its tile, a supplied model, or a file. */
export function LookFields({ id }: { id: string }) {
  const { doc } = useStudio();
  const look = doc.layout.blocks[id]?.look ?? null;
  const shown = lookOf(doc, id);
  const url = shown?.is === "model" ? shown.url : null;
  const now = useMemo(() => (url ? countIn(url) : null), [url]);
  const file = look?.from === "file" ? look.file : null;
  const before = file ? originalOf(file) : undefined;
  const most = before ?? now ?? 0;
  const options: [string, string][] = [
    ["", l.standard],
    ...Object.entries(starterModels).map(
      ([key, { name }]): [string, string] => [key, name],
    ),
    ...(file ? [["file", l.own] as [string, string]] : []),
  ];
  return (
    <>
      <ChoiceField
        label={l.label}
        help={l.tip}
        value={look?.from === "supplied" ? look.name : file ? "file" : ""}
        options={options}
        change={(name) => {
          if (name === "file") return;
          chooseLook(id, name ? { from: "supplied", name } : null);
        }}
      />
      <button
        type="button"
        className="button soft"
        onClick={() => void pickOwnLook(id)}
      >
        {l.pick}
      </button>
      {look && (
        <button
          type="button"
          className="button soft"
          onClick={() => turnLook(id)}
        >
          {l.turn}
        </button>
      )}
      {file && now !== null && (
        <>
          <SettingRow label={l.triangles}>
            {() => <span>{before ? l.of(now, before) : l.count(now)}</span>}
          </SettingRow>
          <ChoiceField
            label={l.detail}
            help={l.detailTip}
            value={`${details.find((it) => it >= now) ?? details.at(-1)}`}
            options={details
              .filter((_, i) => i === 0 || (details[i - 1] ?? 0) < most)
              .map((it) => [`${it}`, l.upTo(it)])}
            change={(value) => void changeDetail(id, file, Number(value))}
          />
        </>
      )}
    </>
  );
}
