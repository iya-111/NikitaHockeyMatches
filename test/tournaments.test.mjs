import assert from "node:assert/strict";
import test from "node:test";
import { arctic } from "../dist/tournaments/arctic.js";
import { ekids } from "../dist/tournaments/ekids.js";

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

test("Nikita's remaining games advance at the scheduled end in tournament local time", async () => {
  const { remainingNikitaMatchIds } = await import("../dist/tournaments/next-match.js");
  const remaining = (now) => remainingNikitaMatchIds(arctic, new Date(now));
  assert.deepEqual(remaining("2026-12-06T20:00:00Z"), ["group-2-1", "group-2-2"]);
  assert.deepEqual(remaining("2026-12-07T04:07:59Z"), ["group-2-1", "group-2-2"]);
  assert.deepEqual(remaining("2026-12-07T04:08:00Z"), ["group-2-2"]);
  assert.deepEqual(remaining("2026-12-07T04:30:00Z"), []);
  assert.deepEqual(remaining("2026-12-08T00:00:00Z"), []);
});
