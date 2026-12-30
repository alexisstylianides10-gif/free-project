import type { Card } from "@cards/pilotta";
import { useEffect, useRef, useState } from "preact/hooks";
import type { Language, Strings } from "../strings.ts";
import { CardFace, cardName } from "./Card.tsx";
import { LESSONS, type Lesson, type Step } from "./lessons.ts";
import { Rich } from "./Rich.tsx";

const DONE = "cards.lessons";

function readDone(): string[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(DONE) ?? "[]");
    return Array.isArray(list) ? list.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}

interface Props {
  t: Strings;
  language: Language;
  onClose: () => void;
}

export function Lessons({ t, language, onClose }: Props) {
  const [done, setDone] = useState(readDone);
  const [open, setOpen] = useState<Lesson | null>(null);

  const finish = (lesson: Lesson) => {
    const list = [...new Set([...done, lesson.id])];
    setDone(list);
    try {
      localStorage.setItem(DONE, JSON.stringify(list));
    } catch {}
    setOpen(LESSONS[LESSONS.indexOf(lesson) + 1] ?? null);
  };

  if (open) return <LessonScreen key={open.id} lesson={open} t={t} language={language} onDone={() => finish(open)} onBack={() => setOpen(null)} />;
  const next = LESSONS.find((l) => !done.includes(l.id));
  return (
    <main class="learn">
      <h1>{t.learn}</h1>
      <ol class="lesson-list">
        {LESSONS.map((lesson) => (
          <li key={lesson.id}>
            <button type="button" class={lesson === next ? "next" : ""} onClick={() => setOpen(lesson)}>
              <span>{lesson.title[language]}</span>
              {done.includes(lesson.id) && <small>{t.lessonDone}</small>}
            </button>
          </li>
        ))}
      </ol>
      <button type="button" class="plain wide" onClick={onClose}>{t.home}</button>
    </main>
  );
}

function LessonScreen({ lesson, t, language, onDone, onBack }: { lesson: Lesson; t: Strings; language: Language; onDone: () => void; onBack: () => void }) {
  const [index, setIndex] = useState(0);
  const last = index === lesson.steps.length - 1;
  return (
    <main class="learn">
      <div class="lesson-top">
        <button type="button" class="back" onClick={onBack}>{t.back}</button>
        <progress max={lesson.steps.length} value={index + 1} aria-label={`${index + 1} / ${lesson.steps.length}`} />
      </div>
      <h1>{lesson.title[language]}</h1>
      <StepView key={index} step={lesson.steps[index]!} t={t} language={language} last={last} onNext={() => (last ? onDone() : setIndex(index + 1))} />
    </main>
  );
}

function StepView({ step, t, language, last, onNext }: { step: Step; t: Strings; language: Language; last: boolean; onNext: () => void }) {
  const [picked, setPicked] = useState<Card[]>([]);
  const [chosen, setChosen] = useState<number | null>(null);
  const [answer, setAnswer] = useState<"good" | "bad" | null>(null);
  const text = useRef<HTMLParagraphElement>(null);
  useEffect(() => text.current?.focus(), []);
  const solved = step.kind === "tell" || answer === "good";

  const tap = (card: Card) => {
    if (solved) return;
    if (step.kind === "pick") {
      setPicked([card]);
      setAnswer(step.right(card) ? "good" : "bad");
    } else {
      setAnswer(null);
      setPicked(picked.includes(card) ? picked.filter((c) => c !== card) : [...picked, card]);
    }
  };
  const check = () => {
    if (step.kind !== "pickAll") return;
    setAnswer(step.hand.every((c) => step.right(c) === picked.includes(c)) ? "good" : "bad");
  };

  const row = (cards: Card[], live: boolean, name: string) => (
    <div class={`lesson-cards ${name}`} style={{ "--n": cards.length }}>
      {cards.map((card) => {
        const mark = picked.includes(card) ? (answer ? answer : "picked") : "";
        return live ? (
          <button key={card} type="button" class={`card ${mark}`} aria-label={cardName(card, t)} aria-pressed={picked.includes(card)} onClick={() => tap(card)}>
            <CardFace card={card} />
          </button>
        ) : (
          <span key={card} class="card" role="img" aria-label={cardName(card, t)}><CardFace card={card} /></span>
        );
      })}
    </div>
  );

  const hand = step.kind === "pick" || step.kind === "pickAll" ? step.hand : undefined;
  const shown = step.kind === "tell" || step.kind === "choose" ? step.cards : undefined;
  return (
    <>
      <p class="lesson-text" tabIndex={-1} ref={text}><Rich text={step.text[language]} suits={t.suits} /></p>
      {step.trump && (step.trick || hand) && <p class="lesson-trump">{t.trump}: <Rich text={`{${step.trump}}`} suits={t.suits} /></p>}
      {step.trick && (
        <section>
          {hand && <h2>{t.onTable}</h2>}
          {row(step.trick, step.kind === "pick" && step.from === "trick", "on-table")}
        </section>
      )}
      {hand && <section><h2>{t.hand}</h2>{row(hand, true, "")}</section>}
      {shown && row(shown, false, "")}
      {step.kind === "choose" && (
        <div class="options">
          {step.options.map((option, i) => (
            <button
              key={i}
              type="button"
              class={`plain ${chosen === i && answer ? answer : ""}`}
              aria-pressed={chosen === i}
              onClick={() => {
                if (solved) return;
                setChosen(i);
                setAnswer(i === step.right ? "good" : "bad");
              }}
            >
              <Rich text={option[language]} suits={t.suits} />
            </button>
          ))}
        </div>
      )}
      <div class="lesson-foot">
        <p class={`answer ${answer ?? ""}`} role="status">
          {answer && step.kind !== "tell" && <Rich text={step[answer][language]} suits={t.suits} />}
        </p>
        {solved ? (
          <button type="button" class="main wide" onClick={onNext}>{last ? t.finishLesson : t.next}</button>
        ) : (
          step.kind === "pickAll" && <button type="button" class="main wide" disabled={picked.length === 0} onClick={check}>{t.check}</button>
        )}
      </div>
    </>
  );
}
