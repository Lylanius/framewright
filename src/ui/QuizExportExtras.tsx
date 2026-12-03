/**
 * Shown on the export screen after a quiz video is made: a box of YouTube chapters
 * (the exact start time of every round) and a ready-to-paste social caption, each
 * with a one-tap Copy button. Nothing here leaves the device.
 */
import { useMemo, useState } from 'react';
import { socialCaption } from '../core/pokeExtras';
import { quizChapters, type QuizKind } from '../core/quiz';
import type { QuizMeta } from '../core/types';
import { Icon } from './components/Icon';

async function copyText(text: string, field: HTMLTextAreaElement | null): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* fall through to the old way */ }
  try {
    if (!field) return false;
    field.focus();
    field.select();
    return document.execCommand('copy');
  } catch { return false; }
}

function CopyBox({ title, hint, value, onChange, label, rows }: { title: string; hint?: string; value: string; onChange?: (v: string) => void; label: string; rows: number }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const [field, setField] = useState<HTMLTextAreaElement | null>(null);
  return (
    <div className="export-copy">
      <div className="row" style={{ gap: 8 }}>
        <b className="grow">{title}</b>
        <button className="btn sm primary" onClick={() => { void copyText(value, field).then((ok) => { setState(ok ? 'copied' : 'failed'); window.setTimeout(() => setState('idle'), 2500); }); }}>
          <Icon name="copy" size={13} />{state === 'copied' ? 'Copied!' : state === 'failed' ? 'Press and hold to copy' : label}
        </button>
      </div>
      <textarea ref={setField} className="input mono" rows={rows} value={value} readOnly={!onChange} onChange={(e) => onChange?.(e.target.value)} onFocus={(e) => e.target.select()} aria-label={title} />
      {hint && <small className="faint">{hint}</small>}
    </div>
  );
}

export function QuizExportExtras({ meta }: { meta: QuizMeta }) {
  const chapters = useMemo(() => quizChapters(meta), [meta]);
  const [caption, setCaption] = useState(() => socialCaption(meta.kind as QuizKind, meta.rounds, meta.firstRound));
  return (
    <div className="export-extras">
      <CopyBox title="YouTube chapters" label="Copy YouTube Timestamps" value={chapters.lines.join('\n')} rows={Math.min(10, Math.max(3, chapters.lines.length))}
        hint={chapters.tooShort ? 'Heads up: YouTube only makes chapters if every one is at least 10 seconds long, and some of your rounds are shorter. Raise the thinking or reveal time to fix that.' : 'Paste this into your YouTube description — the first line must stay at 0:00.'} />
      <CopyBox title="Social caption" label="Copy caption" value={caption} onChange={setCaption} rows={6} hint="A hook, a call to action and five hashtags — edit it here if you like." />
    </div>
  );
}
