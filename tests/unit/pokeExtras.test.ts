import { describe, expect, it } from 'vitest';
import { cleanFlavor, formatStat, hideName, higherOf, HILO_QUESTIONS, pickEntry, pickStat, socialCaption, type HiloValues } from '../../src/core/pokeExtras';
import { chapterTime, quizChapters, quizLength, roundPlan, halfwayRound, endScreenLength } from '../../src/core/quiz';

describe('Pokédex entries', () => {
  it('cleans line breaks and form feeds', () => {
    expect(cleanFlavor('It stores electricity\nin its cheeks.\fWhen angry, it dis\u00adcharges.')).toBe('It stores electricity in its cheeks. When angry, it discharges.');
  });
  it('hides the name, in any capitalisation and with ’s', () => {
    expect(hideName('PIKACHU stores power. Pikachu’s tail is shaped like a bolt.', 'Pikachu')).toBe('_____ stores power. _____’s tail is shaped like a bolt.');
    expect(hideName('Mr. Mime mimes. MR. MIME is shy.', 'Mr. Mime')).toBe('_____ mimes. _____ is shy.');
    expect(hideName('Eevee evolves. Eeveelution is not Eevee.', 'Eevee')).toBe('_____ evolves. Eeveelution is not _____.');
  });
  it('picks a short entry (under 130 characters) with the name hidden', () => {
    const long = 'Bulbasaur can be seen napping in bright sunlight. There is a seed on its back. By soaking up the sun’s rays, the seed grows progressively larger.';
    const short = 'A strange seed was planted on its back at birth.\nThe plant sprouts and grows with this Pokémon.';
    for (let i = 0; i < 20; i++) {
      const e = pickEntry([long, short], 'Bulbasaur', () => i / 20)!;
      expect(e.length).toBeLessThanOrEqual(130);
      expect(e).not.toMatch(/Bulbasaur/i);
      expect(e).not.toMatch(/[\n\f]/);
    }
  });
  it('trims a long entry to whole sentences when nothing short exists', () => {
    const long = 'Ivysaur has a bud on its back. It slowly grows bigger as it takes in sunlight. When the bud is about to bloom, a sweet scent fills the air around it for miles.';
    const e = pickEntry([long], 'Ivysaur')!;
    expect(e).toBe('_____ has a bud on its back. It slowly grows bigger as it takes in sunlight.'.length <= 130 ? '_____ has a bud on its back. It slowly grows bigger as it takes in sunlight.' : e);
    expect(e.length).toBeLessThanOrEqual(130);
  });
  it('gives null when there is no English text', () => { expect(pickEntry([], 'Pikachu')).toBeNull(); });
});

describe('Higher or lower', () => {
  const a: HiloValues = { weight: 60, height: 4, speed: 90, attack: 55 };
  const b: HiloValues = { weight: 60, height: 8, speed: 90, attack: 80 };
  it('formats weight in kg and height in m', () => {
    expect(formatStat('weight', 450)).toBe('45.0 kg');
    expect(formatStat('weight', 1205)).toBe('120.5 kg');
    expect(formatStat('height', 17)).toBe('1.7 m');
    expect(formatStat('speed', 110)).toBe('110');
  });
  it('never picks a tied stat', () => {
    for (let i = 0; i < 30; i++) expect(['height', 'attack']).toContain(pickStat(a, b, () => i / 30));
    expect(pickStat(a, a)).toBeNull();
  });
  it('the bigger number wins', () => { expect(higherOf(10, 20)).toBe(1); expect(higherOf(30, 20)).toBe(0); });
  it('has a question for each stat', () => { expect(HILO_QUESTIONS.weight).toBe('WHO IS HEAVIER?'); expect(HILO_QUESTIONS.attack).toBe('HIGHER ATTACK?'); });
});

describe('social caption', () => {
  it('has a hook, a call to action and exactly five hashtags, with the round count', () => {
    for (const k of ['guess', 'shiny', 'fake', 'odd', 'detail', 'cry', 'zoomout', 'hilo', 'dex'] as const) {
      const c = socialCaption(k, 30);
      expect(c.match(/#\w+/g)).toHaveLength(5);
      expect(c).toContain('30 rounds');
      expect(c).toContain('Drop your score below 👇');
    }
    expect(socialCaption('shiny', 30)).toContain('#Pokemon #PokemonQuiz #ShinyPokemon #Anime #Gaming');
    expect(socialCaption('shiny', 2)).toContain('Drop your pick below 👇');
  });
});

describe('timing: ramp, end screen, chapters', () => {
  const base = { thinkSeconds: 5, revealSeconds: 3, intro: false, introSeconds: 2.5 };
  it('rounds are all alike without the ramp', () => {
    const plan = roundPlan({ ...base, ramp: false }, 20);
    expect(new Set(plan.map((p) => p.len))).toEqual(new Set([9]));
    expect(plan[1].at).toBe(9);
  });
  it('the ramp needs 15 rounds, then thinks 6 s / 5 s / 4 s across the thirds, labelled EASY / MEDIUM / HARD', () => {
    expect(roundPlan({ ...base, ramp: true }, 14).every((p) => !p.tier && p.think === 5)).toBe(true);
    const plan = roundPlan({ ...base, ramp: true }, 15);
    expect(plan.slice(0, 5).map((p) => [p.think, p.tier])).toEqual(Array(5).fill([6, 'EASY']));
    expect(plan.slice(5, 10).map((p) => [p.think, p.tier])).toEqual(Array(5).fill([5, 'MEDIUM']));
    expect(plan.slice(10).map((p) => [p.think, p.tier])).toEqual(Array(5).fill([4, 'HARD']));
    // each round starts where the last ended
    plan.forEach((p, i) => { if (i) expect(p.at).toBeCloseTo(plan[i - 1].at + plan[i - 1].len); });
  });
  it('the hardest round never thinks under 2 s', () => {
    expect(roundPlan({ ...base, thinkSeconds: 2, ramp: true }, 15).at(-1)!.think).toBe(2);
  });
  it('the end card adds exactly 5 s', () => {
    expect(quizLength({ ...base, ramp: false, endScreen: true }, 10) - quizLength({ ...base, ramp: false, endScreen: false }, 10)).toBe(5);
    expect(endScreenLength({ endScreen: true }, 0)).toBe(0);
  });
  it('halfway badge sits on the middle round of 10+ round quizzes only', () => {
    expect(halfwayRound(9)).toBe(-1);
    expect(halfwayRound(10)).toBe(4); // round 5
    expect(halfwayRound(15)).toBe(7); // round 8
  });
  it('chapters list every round start', () => {
    expect(chapterTime(0)).toBe('0:00');
    expect(chapterTime(9)).toBe('0:09');
    expect(chapterTime(3725)).toBe('1:02:05');
    const noIntro = quizChapters({ firstRound: 1, roundStarts: [0, 9, 18], roundLengths: [9, 9, 9] });
    expect(noIntro.lines).toEqual(['0:00 Round 1', '0:09 Round 2', '0:18 Round 3']);
    expect(noIntro.tooShort).toBe(true); // 9 s is under YouTube's 10 s minimum
    const intro = quizChapters({ firstRound: 5, roundStarts: [2.5, 14.5], roundLengths: [12, 12] });
    expect(intro.lines).toEqual(['0:00 Intro', '0:02 Round 5', '0:14 Round 6']);
    expect(intro.tooShort).toBe(false);
  });
});
