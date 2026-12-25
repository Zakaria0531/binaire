"use client";

import { useState } from "react";
import { isValidSize, MAX_SIZE } from "@/lib/solver/types";

const PRESETS = [6, 8, 10, 12, 14];

interface GridSizeSelectorProps {
  value: number;
  onChange: (size: number) => void;
}

export default function GridSizeSelector({ value, onChange }: GridSizeSelectorProps) {
  const [custom, setCustom] = useState("");
  const [error, setError] = useState<string | null>(null);

  const isPreset = PRESETS.includes(value);

  function applyCustom(raw: string) {
    setCustom(raw);
    if (raw.trim() === "") {
      setError(null);
      return;
    }
    const n = Number(raw);
    if (!Number.isInteger(n)) {
      setError("Vul een heel getal in.");
      return;
    }
    if (!isValidSize(n)) {
      setError(`Kies een even getal van 4 tot en met ${MAX_SIZE}.`);
      return;
    }
    setError(null);
    onChange(n);
  }

  return (
    <div className="flex flex-col gap-3">
      <label className="text-sm font-medium text-zinc-700">
        Formaat
      </label>
      <div className="flex flex-wrap gap-2">
        {PRESETS.map((n) => {
          const active = value === n;
          return (
            <button
              key={n}
              type="button"
              onClick={() => {
                setCustom("");
                setError(null);
                onChange(n);
              }}
              aria-pressed={active}
              className={
                "min-w-16 rounded-lg border px-4 py-2 text-sm font-medium transition-colors " +
                (active
                  ? "border-indigo-500 bg-indigo-500 text-white shadow-sm"
                  : "border-zinc-300 bg-white text-zinc-700 hover:border-indigo-400")
              }
            >
              {n}×{n}
            </button>
          );
        })}
      </div>

      <div className="flex flex-col gap-1">
        <div className="flex items-center gap-2">
          <span className="text-sm text-zinc-500">Ander formaat:</span>
          <input
            type="number"
            inputMode="numeric"
            min={4}
            max={MAX_SIZE}
            step={2}
            placeholder="bijv. 4"
            value={custom}
            onChange={(e) => applyCustom(e.target.value)}
            aria-invalid={error !== null}
            className={
              "w-28 rounded-lg border bg-white px-3 py-1.5 text-sm text-zinc-900 outline-none transition-colors focus:border-indigo-500 " +
              (error
                ? "border-red-400 focus:border-red-500"
                : !isPreset && custom
                  ? "border-indigo-500"
                  : "border-zinc-300")
            }
          />
        </div>
        {error && <p className="text-xs text-red-500">{error}</p>}
      </div>
    </div>
  );
}
