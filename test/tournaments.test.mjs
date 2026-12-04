import assert from "node:assert/strict";
import test from "node:test";
import { arctic } from "../dist/tournaments/arctic.js";
import { ekids } from "../dist/tournaments/ekids.js";
import { confirmedPlace, finalPlacements, placementAssignments } from "../dist/tournaments/placements.js";
import { nikitaStatistics, teamStatistics } from "../dist/tournaments/statistics.js";
import { matchTeams, scheduleProgress, updateMatchLineup, updateMatchResult } from "../dist/tournaments/next-match.js";

for (const [tournament, teamCount, matchCount, nikitaTeam] of [
  [arctic, 9, 24, "D13 Юность Б"],
  [ekids, 8, 20, "D13-4"],
]) {
  test(`${tournament.name} has the scheduled matches and valid participant references`, () => {
    const teams = tournament.groups.flatMap((group) => group.teams);
    const matchesById = new Map();
    const lastMatchByRink = new Map();

    assert.equal(teams.length, teamCount);
    assert.equal(new Set(teams.map((team) => team.id)).size, teamCount);
    assert.equal(teams.find((team) => team.id === tournament.nikitaTeamId)?.name, nikitaTeam);
    assert.equal(tournament.matches.length, matchCount);

    for (const match of tournament.matches) {
      assert.ok(!matchesById.has(match.id), match.id);
      assert.ok(match.start < match.end, match.id);
      assert.ok((lastMatchByRink.get(match.rink)?.end ?? "") <= match.start, match.id);
      assert.notDeepEqual(...match.participants);
      for (const participant of match.participants) {
        if (participant.kind === "team") {
          assert.ok(teams.some((team) => team.id === participant.teamId), participant.teamId);
        } else if (participant.kind === "groupPlace") {
          const group = tournament.groups.find((group) => group.id === participant.groupId);
          assert.ok(group && participant.place >= 1 && participant.place <= group.teams.length);
        } else {
          const previous = matchesById.get(participant.matchId);
          assert.ok(previous && previous.end <= match.start, participant.matchId);
        }
      }
      matchesById.set(match.id, match);
      lastMatchByRink.set(match.rink, match);
    }
  });
}

test("EKIDS placement games use the outcomes of their respective brackets", () => {
  const finals = ekids.matches.filter((match) => match.id.startsWith("place-"));
  assert.deepEqual(finals.map(({ id, participants }) => [id, participants.map(({ kind, matchId }) => [kind, matchId])]), [
    ["place-7", [["loser", "lower-a"], ["loser", "lower-b"]]],
    ["place-5", [["winner", "lower-a"], ["winner", "lower-b"]]],
    ["place-1", [["winner", "upper-a"], ["winner", "upper-b"]]],
    ["place-3", [["loser", "upper-a"], ["loser", "upper-b"]]],
  ]);
});

test("Arctic cup matches draw from the appropriate knockout rounds", () => {
  const matchById = new Map(arctic.matches.map((match) => [match.id, match]));
  for (const [index, [first, second]] of [[3, 2], [2, 1], [1, 3]].entries()) {
    for (const [cup, kind, round] of [
      ["super", "winner", "semi"], ["small", "loser", "quarter"], ["big", "loser", "semi"],
    ]) {
      assert.deepEqual(matchById.get(`${cup}-${index + 1}`).participants, [
        { kind, matchId: `${round}-${first}` },
        { kind, matchId: `${round}-${second}` },
      ]);
    }
  }
});


function score(tournament, matchId, goals, teams) {
  const match = tournament.matches.find((item) => item.id === matchId);
  return { matchId, goals, teams: teams ?? match.participants.map((participant) => participant.teamId) };
}

test("EKIDS advances by saved scores and permits selecting a playoff with an unknown opponent", () => {
  let progress = { results: [], choice: null };
  const frontier = () => scheduleProgress(ekids, progress).frontier.map((match) => match.id);
  assert.equal(ekids.date, "2026-11-07");
  assert.deepEqual(frontier(), ["group-1-1"]);

  for (const id of ["group-1-1", "group-1-4", "group-1-6"]) {
    progress = updateMatchResult(ekids, progress, score(ekids, id, [0, 0])).progress;
  }
  assert.deepEqual(frontier(), ["upper-a", "lower-a", "upper-b", "lower-b"]);

  progress.choice = { matchId: "upper-a", side: 0 };
  assert.deepEqual(scheduleProgress(ekids, progress).selected, progress.choice);
  progress = updateMatchResult(ekids, progress, score(ekids, "upper-a", [3, 1], ["d13-4", null])).progress;
  assert.equal(progress.choice, null);
  assert.deepEqual(frontier(), ["place-1"]);
});

test("Arctic group winners and quarterfinal candidates can have different next match times", () => {
  const progress = {
    choice: null,
    results: [
      score(arctic, "group-2-1", [1, 0]),
      score(arctic, "group-2-2", [1, 0]),
    ],
  };
  assert.deepEqual(scheduleProgress(arctic, progress).frontier.map((match) => match.id), [
    "quarter-2", "quarter-3", "semi-1",
  ]);
});

test("A drawn elimination match keeps both paths until the next game is selected", () => {
  const progress = {
    choice: null,
    results: [
      score(arctic, "group-2-1", [4, 0]),
      score(arctic, "group-2-2", [0, 4]),
      score(arctic, "semi-1", [1, 1], ["d13-b", null]),
    ],
  };
  assert.deepEqual(scheduleProgress(arctic, progress).frontier.map((match) => match.id), ["super-2", "big-2"]);
});

test("Editing a semifinal checks the participants of saved placement matches", () => {
  const progress = {
    choice: null,
    bestPlayerOfTournament: true,
    results: [
      score(ekids, "upper-a", [3, 1], ["d13-4", null]),
      score(ekids, "place-1", [2, 0], ["d13-4", null]),
    ],
  };
  const update = updateMatchResult(ekids, progress, score(ekids, "upper-a", [1, 3], ["d13-4", null]));
  assert.deepEqual(update.removed, ["Матч за 1-е место"]);
  assert.deepEqual(update.progress.results.map((result) => result.matchId), ["upper-a"]);
  assert.equal(update.progress.bestPlayerOfTournament, true);
});

test("A saved score with an initially unknown opponent is flagged if a resolved opponent changes", () => {
  const progress = {
    choice: null,
    results: [
      score(ekids, "upper-a", [3, 1], ["d13-4", null]),
      score(ekids, "upper-b", [2, 1], ["d13-3", "avto"]),
      score(ekids, "place-1", [2, 0], ["d13-4", null]),
    ],
  };
  const update = updateMatchResult(ekids, progress, score(ekids, "upper-b", [0, 1], ["d13-3", "avto"]));
  assert.deepEqual(update.removed, ["Матч за 1-е место"]);
});

test("The result between other Arctic teams can change Nikita's group place and next game", () => {
  const progress = {
    choice: null,
    results: [
      score(arctic, "group-2-1", [1, 0]),
      score(arctic, "group-2-2", [1, 0]),
    ],
  };

  const nextAfter = (goals) => {
    const { progress: updated } = updateMatchResult(arctic, progress, score(arctic, "group-2-3", goals));
    return scheduleProgress(arctic, updated).frontier.map((match) => match.id);
  };

  assert.deepEqual(nextAfter([0, 1]), ["quarter-2"]);
  assert.deepEqual(nextAfter([2, 1]), ["quarter-2", "quarter-3", "semi-1"]);
});

test("Nikita's individual goals are optional and cannot exceed his team's score", () => {
  const progress = { results: [], choice: null };
  const entry = score(ekids, "group-1-1", [4, 2]);
  for (const nikitaGoals of [0, 2]) {
    const saved = updateMatchResult(ekids, progress, { ...entry, nikitaGoals }).progress.results[0];
    assert.equal(saved.nikitaGoals, nikitaGoals);
  }
  assert.equal(updateMatchResult(ekids, progress, entry).progress.results[0].nikitaGoals, undefined);
  for (const nikitaGoals of [-1, 0.5, 3]) {
    assert.throws(() => updateMatchResult(ekids, progress, { ...entry, nikitaGoals }), /шайб Никиты/);
  }
  const otherMatch = score(ekids, "group-1-2", [2, 1]);
  assert.throws(() => updateMatchResult(ekids, progress, { ...otherMatch, nikitaGoals: 1 }), /шайб Никиты/);
});

test("EKIDS placement games narrow a team's range and assign places after a decisive result", () => {
  const progress = {
    choice: null,
    results: [
      score(ekids, "upper-a", [3, 1], ["d13-4", "d13-3"]),
      score(ekids, "upper-b", [2, 0], ["kedr", "avto"]),
    ],
  };
  const places = () => finalPlacements(ekids, scheduleProgress(ekids, progress));
  assert.deepEqual([...places().get("d13-4")], [1, 2]);
  assert.equal(confirmedPlace(ekids, scheduleProgress(ekids, progress), ekids.nikitaTeamId), undefined);
  assert.deepEqual([...places().get("d13-3")], [3, 4]);
  progress.results.push(score(ekids, "place-1", [1, 1], ["d13-4", "kedr"]));
  assert.deepEqual([...places().get("d13-4")], [1, 2]);
  progress.results[2] = score(ekids, "place-1", [1, 2], ["d13-4", "kedr"]);
  assert.deepEqual([...places().get("d13-4")], [2]);
  assert.equal(confirmedPlace(ekids, scheduleProgress(ekids, progress), ekids.nikitaTeamId), 2);
  assert.deepEqual([...places().get("kedr")], [1]);
});

test("Arctic cup places use their overall ranges and points as scores arrive", () => {
  const lineups = {
    super: ["d13-b", "buran", "akm-a"],
    big: ["akm-b", "spartak-a", "spartak-b"],
    small: ["d13-a", "spartak-v", "ice-style"],
  };
  const options = new Map();
  const results = new Map();
  for (const [cup, lineup] of Object.entries(lineups)) {
    for (const [index, [first, second]] of [[2, 1], [1, 0], [0, 2]].entries()) {
      options.set(`${cup}-${index + 1}`, [new Set([lineup[first]]), new Set([lineup[second]])]);
    }
  }
  const places = () => finalPlacements(arctic, { options, results });
  assert.deepEqual([...places().get("d13-b")], [1, 2, 3]);
  assert.deepEqual([...places().get("akm-b")], [4, 5, 6]);
  assert.deepEqual([...places().get("d13-a")], [7, 8, 9]);

  results.set("super-2", { goals: [0, 1] });
  results.set("super-3", { goals: [2, 0] });
  assert.deepEqual([...places().get("d13-b")], [1]);

  results.set("super-2", { goals: [2, 0] });
  results.set("super-1", { goals: [1, 0] });
  for (const id of ["d13-b", "buran", "akm-a"]) {
    assert.deepEqual([...places().get(id)], [1, 2, 3]);
  }
});

test("Partial cup standings keep first place possible even if a tied rival has more goals", async () => {
  const { possibleRanks } = await import("../dist/tournaments/ranking.js");
  const places = possibleRanks(["A", "B", "C"], [
    { sides: [0, 1], goals: [10, 0] },
    { sides: [2, 0], goals: [11, 0] },
    { sides: [1, 2] },
  ]);
  assert.equal(places[0].has("A"), true);
  assert.equal(places[1].has("A"), true);
});

test("Other teams' outcome-only results determine group points and update the next game", () => {
  const progress = {
    choice: null,
    results: [
      score(arctic, "group-2-1", [1, 0]),
      score(arctic, "group-2-2", [1, 0]),
    ],
  };
  const entry = { matchId: "group-2-3", teams: ["spartak-v", "buran"], outcome: 1 };
  const win = updateMatchResult(arctic, progress, entry).progress;
  const draw = updateMatchResult(arctic, win, { ...entry, outcome: "draw" }).progress;
  assert.equal(win.results.at(-1).goals, undefined);
  assert.deepEqual(scheduleProgress(arctic, win).frontier.map((match) => match.id), ["quarter-2"]);
  assert.deepEqual(scheduleProgress(arctic, draw).frontier.map((match) => match.id), ["quarter-2"]);
  const exact = updateMatchResult(arctic, draw, score(arctic, "group-2-3", [2, 1])).progress;
  assert.deepEqual(scheduleProgress(arctic, exact).frontier.map((match) => match.id), ["quarter-2", "quarter-3", "semi-1"]);
});

test("An outcome without goals advances a winner and preserves uncertainty on tied points", async () => {
  const { possibleRanks } = await import("../dist/tournaments/ranking.js");
  const places = possibleRanks(["A", "B", "C"], [
    { sides: [0, 1], goals: [1, 0] },
    { sides: [2, 0], goals: [2, 0] },
    { sides: [1, 2], outcome: 0 },
  ]);
  assert.equal(places[0].has("A"), true);
  assert.equal(places[0].has("B"), true);
  assert.equal(places[0].has("C"), true);

  const progress = { choice: null, results: [
    { matchId: "upper-a", teams: ["avto", "d13-3"], outcome: 0 },
  ] };
  const { options } = scheduleProgress(ekids, progress);
  assert.deepEqual([...options.get("place-1")[0]], ["avto"]);
  assert.deepEqual([...options.get("place-3")[0]], ["d13-3"]);

  const { progress: decided } = updateMatchResult(ekids, progress,
    { matchId: "place-1", teams: ["avto", "kedr"], outcome: 1 });
  const final = finalPlacements(ekids, scheduleProgress(ekids, decided));
  assert.equal(final.get("kedr").has(1), true);
  assert.equal(final.get("kedr").has(2), false);
  assert.equal(final.get("avto").has(1), false);
  assert.equal(final.get("avto").has(2), true);
});

test("A head-to-head draw leaves teams tied on points despite different goal totals", async () => {
  const { possibleRanks } = await import("../dist/tournaments/ranking.js");
  const places = possibleRanks(["A", "B", "C"], [
    { sides: [0, 2], goals: [5, 0] },
    { sides: [1, 2], goals: [1, 0] },
    { sides: [0, 1], outcome: "draw" },
  ]);
  assert.deepEqual(places.map((teams) => [...teams]), [["A", "B"], ["A", "B"], ["C"]]);
});

test("A manually assigned EKIDS opponent is kept only while allowed by the bracket", () => {
  const progress = {
    choice: { matchId: "upper-a", side: 0, opponentId: "kedr" },
    results: [
      score(ekids, "group-1-1", [0, 3]),
      score(ekids, "group-1-4", [3, 0]),
      score(ekids, "group-1-6", [3, 0]),
    ],
  };
  const state = scheduleProgress(ekids, progress);
  assert.equal(state.selectedOpponent, "kedr");
  assert.equal(scheduleProgress(ekids, {
    ...progress, choice: { ...progress.choice, opponentId: "avto" },
  }).selectedOpponent, undefined);

  const update = updateMatchResult(ekids, progress, score(ekids, "upper-a", [3, 1], ["d13-4", "kedr"]));
  assert.equal(update.progress.choice, null);
  assert.deepEqual(update.progress.results.at(-1).teams, ["d13-4", "kedr"]);
});

test("Two unresolved EKIDS matches keep separate lineups before scores are entered", () => {
  const empty = { choice: null, results: [] };
  const first = updateMatchLineup(ekids, empty, "upper-a", ["avto", "kedr"]);
  const second = updateMatchLineup(ekids, first, "upper-b", ["d13-3", "wings"]);
  const schedule = scheduleProgress(ekids, second);
  assert.deepEqual(matchTeams(schedule.options.get("upper-a")), ["avto", "kedr"]);
  assert.deepEqual(matchTeams(schedule.options.get("upper-b")), ["d13-3", "wings"]);
  assert.equal(schedule.results.size, 0);
  assert.throws(() => updateMatchLineup(ekids, second, "place-1", ["avto", "avto"]), /разные команды/);
  const updated = updateMatchResult(ekids, second, { matchId: "upper-a", teams: ["avto", "kedr"], outcome: 0 });
  assert.deepEqual(matchTeams(scheduleProgress(ekids, updated.progress).options.get("place-1")), ["avto", null]);
  assert.deepEqual(updated.progress.lineups["upper-b"], ["d13-3", "wings"]);
});

test("An earlier result flags a lineup that no longer matches the playoff bracket", () => {
  let progress = updateMatchLineup(ekids, { results: [], choice: null }, "place-1", ["avto", "kedr"]);
  progress = updateMatchResult(ekids, progress, {
    matchId: "upper-a", teams: ["avto", "d13-3"], outcome: 1,
  }).progress;
  const state = scheduleProgress(ekids, progress);
  assert.equal(state.lineupConflicts.has("place-1"), true);
  assert.deepEqual(matchTeams(state.options.get("place-1")), ["d13-3", "kedr"]);
});

test("Different matches cannot assign the same team to conflicting bracket sources", () => {
  const semifinal = updateMatchLineup(arctic, { choice: null, results: [] }, "quarter-2", ["d13-b", null]);
  assert.throws(() => updateMatchLineup(arctic, semifinal, "quarter-3", [null, "d13-b"]), /другого матча/);
  const cup = updateMatchLineup(arctic, { choice: null, results: [] }, "super-1", [null, "d13-b"]);
  assert.throws(() => updateMatchLineup(arctic, cup, "super-2", ["buran", null]), /другого матча/);
});

test("Nikita statistics include played draws and sum only recorded personal goals", () => {
  const progress = { choice: null, results: [
    { ...score(ekids, "group-1-1", [1, 3]), nikitaGoals: 2 },
    score(ekids, "group-1-4", [0, 1]),
    { ...score(ekids, "group-1-6", [1, 1]), nikitaGoals: 0 },
    score(ekids, "group-1-2", [1, 0]),
  ] };
  const stats = nikitaStatistics(ekids.nikitaTeamId, scheduleProgress(ekids, progress));
  assert.deepEqual(stats, { played: 3, wins: 1, losses: 1, goals: 2, matchesWithGoals: 2 });
});

test("Team totals include every played stage and count outcome-only matches without inventing goals", () => {
  const progress = { choice: null, results: [
    score(ekids, "group-1-1", [0, 3]),
    score(ekids, "group-1-3", [2, 1]),
    { matchId: "upper-a", teams: ["avto", "kedr"], outcome: 0 },
    { matchId: "place-1", teams: ["avto", null], outcome: "draw" },
  ] };
  const totals = teamStatistics(scheduleProgress(ekids, progress));
  assert.deepEqual(totals.get("avto"), { played: 4, wins: 2, points: 5, goals: 2, matchesWithScore: 2 });
  assert.deepEqual(totals.get("kedr"), { played: 1, wins: 0, points: 0, goals: 0, matchesWithScore: 0 });
  assert.deepEqual(totals.get("d13-4"), { played: 1, wins: 1, points: 2, goals: 3, matchesWithScore: 1 });
  assert.equal(totals.has("sputnik"), false);
});

test("Manual placements reserve a unique place and leave each other team a valid option", () => {
  const ranges = new Map([
    ["a", new Set([1, 2, 3])],
    ["b", new Set([1, 2])],
    ["c", new Set([1, 2])],
  ]);
  assert.deepEqual([...placementAssignments(ranges).available.get("a")], [3]);

  const assigned = placementAssignments(ranges, { b: 2, c: 2 });
  assert.deepEqual([...assigned.active], [["b", 2]]);
  assert.deepEqual([...assigned.conflicts], ["c"]);
  assert.deepEqual([...assigned.effective.get("c")], [1, 2]);
  assert.deepEqual([...assigned.available.get("c")], [1]);
  assert.deepEqual([...placementAssignments(ranges).available.get("c")], [1, 2]);
});

test("An EKIDS manual place appears in the catalog until a saved final overrides it", () => {
  const progress = { choice: null, assignedPlaces: { "d13-4": 1 }, results: [
    score(ekids, "upper-a", [3, 1], ["d13-4", "d13-3"]),
    score(ekids, "upper-b", [2, 0], ["kedr", "avto"]),
  ] };
  const place = () => confirmedPlace(ekids, scheduleProgress(ekids, progress), ekids.nikitaTeamId, progress.assignedPlaces);
  assert.equal(place(), 1);
  progress.results.push(score(ekids, "place-1", [1, 2], ["d13-4", "kedr"]));
  assert.equal(place(), 2);
  const calculated = finalPlacements(ekids, scheduleProgress(ekids, progress));
  const assignments = placementAssignments(calculated, progress.assignedPlaces);
  assert.equal(assignments.conflicts.has("d13-4"), true);
  assert.deepEqual([...assignments.effective.get("d13-4")], [2]);
});

test("Confirmed Small Cup participation excludes Big Cup places while a playoff score is missing", () => {
  const progress = { choice: null, results: [
    score(arctic, "group-3-1", [5, 3]),
    score(arctic, "group-3-2", [1, 0]),
    { matchId: "quarter-3", teams: [null, "spartak-v"], outcome: 0 },
    { matchId: "semi-3", teams: ["akm-a", null], outcome: 0 },
    score(arctic, "small-1", [3, 1], ["spartak-v", "d13-b"]),
    score(arctic, "small-2", [1, 0], ["d13-b", "akm-b"]),
    { matchId: "small-3", teams: ["akm-b", "spartak-v"], outcome: 0 },
  ] };
  const places = finalPlacements(arctic, scheduleProgress(arctic, progress));
  assert.deepEqual([...places.get("akm-b")], [7, 8, 9]);
  assert.deepEqual([...places.get("spartak-v")], [7, 8, 9]);
  const judges = placementAssignments(places, { "akm-b": 7, "d13-b": 8, "spartak-v": 9 });
  assert.equal(judges.conflicts.size, 0);
  assert.deepEqual([...judges.effective.get("akm-b")], [7]);
  assert.deepEqual([...judges.effective.get("spartak-v")], [9]);
});

test("Nikita's team can record any outcome without a score and earns the corresponding points", () => {
  const match = score(ekids, "group-1-1", [0, 0]);
  const result = { matchId: match.matchId, teams: match.teams, outcome: "draw" };
  const blank = { choice: null, results: [] };
  const { progress } = updateMatchResult(ekids, blank, result);
  const state = scheduleProgress(ekids, progress);
  assert.deepEqual(state.results.get(match.matchId), result);
  assert.deepEqual(teamStatistics(state).get(ekids.nikitaTeamId), {
    played: 1, wins: 0, points: 1, goals: 0, matchesWithScore: 0,
  });
  for (const [outcome, wins, points] of [[0, 0, 0], [1, 1, 2]]) {
    const { progress: next } = updateMatchResult(ekids, blank, { ...result, outcome });
    const updated = scheduleProgress(ekids, next);
    assert.deepEqual(teamStatistics(updated).get(ekids.nikitaTeamId), {
      played: 1, wins, points, goals: 0, matchesWithScore: 0,
    });
  }
});
