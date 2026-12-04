import { recordedOutcome, type MatchGoals, type MatchOutcome } from "./model.js";

export interface RankedMatch {
  readonly sides: readonly [number, number];
  readonly goals?: MatchGoals;
  readonly outcome?: MatchOutcome;
}

export function possibleRanks<T>(teams: readonly T[], matches: readonly RankedMatch[]): Set<T>[] {
  const ranks = teams.map(() => new Set<T>());
  const points = teams.map(() => 0);
  const missing: RankedMatch["sides"][] = [];

  for (const match of matches) {
    const [first, second] = match.sides;
    const outcome = recordedOutcome(match);
    if (outcome === undefined) {
      missing.push(match.sides);
      continue;
    }
    points[first] += outcome === 0 ? 2 : outcome === "draw" ? 1 : 0;
    points[second] += outcome === 1 ? 2 : outcome === "draw" ? 1 : 0;
  }

  function rank(index: number): void {
    const match = missing[index];
    if (match) {
      const [first, second] = match;
      for (const point of [0, 1, 2]) {
        points[first] += point;
        points[second] += 2 - point;
        rank(index + 1);
        points[first] -= point;
        points[second] -= 2 - point;
      }
      return;
    }

    // Команды с одинаковыми очками могут занять любое место внутри своей группы равенства.
    teams.forEach((team, current) => {
      let ahead = 0;
      let tied = 0;
      for (const total of points) {
        if (total > points[current]) ahead++;
        else if (total === points[current]) tied++;
      }
      for (let place = ahead; place < ahead + tied; place++) ranks[place].add(team);
    });
  }

  rank(0);
  return ranks;
}
