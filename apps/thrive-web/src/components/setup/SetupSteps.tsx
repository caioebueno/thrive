"use client";

import { usePathname } from "next/navigation";
import { Check } from "../icons";
import s from "./setup.module.css";

const STEPS = [
  { title: "Connect Facebook", sub: "Where your ads will run" },
  { title: "Your business", sub: "We look you up online" },
  { title: "Set a budget", sub: "The most you’ll spend a week" },
];

/** Which step each setup screen belongs to. */
const STEP_OF_PATH: Record<string, 1 | 2 | 3 | 4> = {
  "/setup/connect": 1,
  "/setup/pick": 1,
  "/setup/business": 2,
  "/setup/budget": 3,
  // Every step done.
  "/setup/setting-up": 4,
};

/** The step list for the screen being shown. */
export function CurrentSetupSteps() {
  const path = usePathname();
  return <SetupSteps current={STEP_OF_PATH[path] ?? 1} />;
}

/** Right side of every setup screen. `current` is 1, 2 or 3, or 4 once all are done. */
export function SetupSteps({ current }: { current: 1 | 2 | 3 | 4 }) {
  return (
    <div className={s.steps}>
      <p className={`serif ${s.stepsTitle}`}>A few steps from you. We handle the rest.</p>
      <ol>
        {STEPS.map((step, i) => (
          <li
            key={step.title}
            className={s.step}
            aria-current={i + 1 === current ? "step" : undefined}
            data-done={i + 1 < current ? true : undefined}
          >
            <span className={s.stepNum}>
              {i + 1 < current ? (
                <>
                  <Check size={16} />
                  <span className="sr-only">Done:</span>
                </>
              ) : (
                i + 1
              )}
            </span>
            <span className={s.stepText}>
              <strong>{step.title}</strong>
              <span>{step.sub}</span>
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}
