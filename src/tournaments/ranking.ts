import { recordedOutcome, type MatchGoals, type MatchOutcome } from "./model.js";

export interface RankedMatch {
  readonly sides: readonly [number, number];
  readonly goals?: MatchGoals;
  readonly outcome?: MatchOutcome;
}

export function possibleRanks<T>(teams: readonly T[], matches: readonly RankedMatch[]): Set<T>[] {
  const ranks = teams.map(() => new Set<T>());
  const points = teams.map(() => 0);
  const minimumGoals = teams.map(() => 0);
  const unknownGoalGames = teams.map(() => 0);
  const unknownMargins = teams.map(() => 0);
  const sharedUnknownGames = teams.map(() => teams.map(() => 0));
  const missing: RankedMatch["sides"][] = [];

  for (const match of matches) {
    const [first, second] = match.sides;
    if (!match.goals) {
      unknownGoalGames[first]++;
      unknownGoalGames[second]++;
      sharedUnknownGames[first][second]++;
      sharedUnknownGames[second][first]++;
    }
    const outcome = recordedOutcome(match);
    if (outcome === undefined) {
      missing.push(match.sides);
      continue;
    }
    points[first] += outcome === 0 ? 2 : outcome === "draw" ? 1 : 0;
    points[second] += outcome === 1 ? 2 : outcome === "draw" ? 1 : 0;
    if (match.goals) {
      minimumGoals[first] += match.goals[0];
      minimumGoals[second] += match.goals[1];
    } else if (outcome !== "draw") {
      const winner = match.sides[outcome];
      minimumGoals[winner]++;
      unknownMargins[winner]++;
    }
  }

  function rank(index: number): void {
    const match = missing[index];
    if (match) {
      const [first, second] = match;
      for (const point of [0, 1, 2]) {
        points[first] += point;
        points[second] += 2 - point;
        const winner = point === 2 ? first : point === 0 ? second : null;
        if (winner !== null) {
          minimumGoals[winner]++;
          unknownMargins[winner]++;
        }
        rank(index + 1);
        if (winner !== null) {
          minimumGoals[winner]--;
          unknownMargins[winner]--;
        }
        points[first] -= point;
        points[second] -= 2 - point;
      }
      return;
    }

    // Неизвестные шайбы, общие для двух соперников в одном матче, сокращаются при сравнении.
    teams.forEach((team, current) => {
      let ahead = 0;
      let tied = 1;
      teams.forEach((_, other) => {
        if (other === current) return;
        const difference = points[other] - points[current];
        if (difference > 0) ahead++;
        if (difference !== 0) return;

        const shared = sharedUnknownGames[current][other];
        const currentCanImprove = unknownGoalGames[current] > shared || unknownMargins[current] > 0;
        const otherCanImprove = unknownGoalGames[other] > shared || unknownMargins[other] > 0;
        if (!currentCanImprove && minimumGoals[other] > minimumGoals[current]) {
          ahead++;
        } else if (otherCanImprove || minimumGoals[other] >= minimumGoals[current]) {
          tied++;
        }
      });
      for (let place = ahead; place < ahead + tied; place++) ranks[place].add(team);
    });
  }

  rank(0);
  return ranks;
}
