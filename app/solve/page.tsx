"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import GridEditor from "@/components/GridEditor";
import SolutionStepper from "@/components/SolutionStepper";
import { solve } from "@/lib/solver/solve";
import type { Grid, SolveResult } from "@/lib/solver/types";
import { loadPendingPuzzle } from "@/lib/session";

interface Solved {
  result: SolveResult;
  // The grid exactly as submitted, so the stepper can replay from it.
  submitted: Grid;
}

export default function SolvePage() {
  const [grid, setGrid] = useState<Grid | null>(null);
  const [solved, setSolved] = useState<Solved | null>(null);

  useEffect(() => {
    // Read the handed-off puzzle on the client only: sessionStorage is
    // unavailable during SSR, and reading it in a lazy initializer would cause a
    // hydration mismatch. A one-time mount read is the correct place for this.
    const pending = loadPendingPuzzle();
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (pending) setGrid(pending.grid);
  }, []);

  if (!grid) {
    return (
      <div className="flex flex-1 items-center justify-center bg-zinc-50 px-4">
        <div className="max-w-md text-center">
          <h1 className="text-lg font-semibold text-zinc-900">
            Nog geen puzzel
          </h1>
          <p className="mt-2 text-sm text-zinc-600">
            Upload eerst een foto van een binaire puzzel.
          </p>
          <Link
            href="/"
            className="mt-4 inline-block rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-500"
          >
            ← Foto uploaden
          </Link>
        </div>
      </div>
    );
  }

  const outcome = solved?.result.outcome;

  return (
    <div className="flex flex-1 flex-col items-center bg-zinc-50 px-4 py-10">
      <main className="w-full max-w-3xl">
        <header className="mb-6 flex items-center justify-between">
          <h1 className="text-xl font-semibold tracking-tight text-zinc-900 sm:text-2xl">
            Controleren en oplossen
          </h1>
          <Link href="/" className="text-sm font-medium text-indigo-600 hover:underline">
            ← Nieuwe puzzel
          </Link>
        </header>

        {!solved && (
          <section className="flex flex-col items-center gap-5 rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm">
            <p className="text-sm text-zinc-600">
              Vergelijk de puzzel met je foto. Klopt een vakje niet? Klik erop om
              te wisselen: <span className="font-mono">·</span> → 0 → 1. Klopt alles, klik dan op Oplossen.
            </p>
            <GridEditor grid={grid} onChange={setGrid} />
            <button
              type="button"
              onClick={() => setSolved({ result: solve(grid), submitted: grid.map((r) => r.slice()) })}
              className="rounded-lg bg-indigo-600 px-6 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-indigo-500"
            >
              Oplossen
            </button>
          </section>
        )}

        {solved && (
          <section className="flex flex-col gap-5">
            <OutcomeBanner outcome={outcome!} />

            {outcome === "unique" && (
              <div className="rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm">
                <SolutionStepper baseGrid={solved.submitted} steps={solved.result.steps} />
              </div>
            )}

            {outcome !== "unique" && (
              <div className="rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm">
                <p className="mb-3 text-sm font-medium text-zinc-700">
                  Jouw ingevulde puzzel:
                </p>
                <GridEditor grid={solved.submitted} />
              </div>
            )}

            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => setSolved(null)}
                className="rounded-lg border border-zinc-300 bg-white px-5 py-2.5 text-sm font-semibold text-zinc-700 transition-colors hover:bg-zinc-100"
              >
                ← Puzzel aanpassen
              </button>
            </div>
          </section>
        )}
      </main>
    </div>
  );
}

function OutcomeBanner({ outcome }: { outcome: SolveResult["outcome"] }) {
  const config = {
    unique: {
      tone: "border-emerald-300 bg-emerald-50 text-emerald-900",
      title: "Opgelost",
      body: "Er is precies één oplossing. Bekijk hieronder stap voor stap hoe je er komt.",
    },
    multiple: {
      tone: "border-amber-300 bg-amber-50 text-amber-900",
      title: "Meerdere oplossingen",
      body: "Een goede binaire puzzel heeft precies één oplossing. Waarschijnlijk is een vakje verkeerd gelezen. Ga terug en vergelijk de puzzel met je foto.",
    },
    unsolvable: {
      tone: "border-red-300 bg-red-50 text-red-900",
      title: "Geen oplossing",
      body: "Met deze cijfers is de puzzel niet op te lossen. Waarschijnlijk is een cijfer verkeerd gelezen. Ga terug en vergelijk de puzzel met je foto.",
    },
    undecided: {
      tone: "border-amber-300 bg-amber-50 text-amber-900",
      title: "Niet gelukt",
      body: "Het oplossen duurde te lang. Waarschijnlijk is een cijfer verkeerd gelezen of gemist. Ga terug en vergelijk de puzzel met je foto.",
    },
  }[outcome];

  return (
    <div className={"rounded-xl border p-4 " + config.tone}>
      <p className="font-semibold">{config.title}</p>
      <p className="mt-1 text-sm opacity-90">{config.body}</p>
    </div>
  );
}
