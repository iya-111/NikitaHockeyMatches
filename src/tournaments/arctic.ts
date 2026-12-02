import { groupMatch, loser, match, place, winner, type Tournament } from "./model.js";

const groupRounds = [
  [["08:50", "09:08"], ["spartak-b", "akm-a"], ["d13-b", "spartak-v"], ["ice-style", "spartak-a"]],
  [["09:12", "09:30"], ["d13-a", "akm-a"], ["buran", "d13-b"], ["ice-style", "akm-b"]],
  [["09:34", "09:52"], ["d13-a", "spartak-b"], ["spartak-v", "buran"], ["spartak-a", "akm-b"]],
] as const;

const cupRounds = [
  [["10:55", "11:13"], 3, 2],
  [["11:17", "11:35"], 2, 1],
  [["11:39", "11:57"], 1, 3],
] as const;

export const arctic: Tournament = {
  id: "arctic-2026-12-05",
  name: "Кубок Арктики",
  date: "2026-12-07",
  icon: "🏆",
  nikitaTeamId: "d13-b",
  groups: [
    { id: "А", teams: [
      { id: "akm-a", name: "АКМ-А", city: "Первоуральск" },
      { id: "spartak-b", name: "Спартаковец-Б", city: "Екатеринбург" },
      { id: "d13-a", name: "D13 Юность-А", city: "Екатеринбург" },
    ] },
    { id: "Б", teams: [
      { id: "d13-b", name: "D13 Юность Б", city: "Екатеринбург" },
      { id: "spartak-v", name: "Спартаковец В", city: "Екатеринбург" },
      { id: "buran", name: "Буран", city: "Ревда" },
    ] },
    { id: "С", teams: [
      { id: "spartak-a", name: "Спартаковец-А", city: "Екатеринбург" },
      { id: "ice-style", name: "Айс Стайл", city: "Екатеринбург" },
      { id: "akm-b", name: "АКМ-Б", city: "Первоуральск" },
    ] },
  ],
  matches: [
    ...groupRounds.flatMap(([time, firstRink, secondRink, thirdRink], index) => [
      groupMatch("А", index + 1, time, 1, firstRink),
      groupMatch("Б", index + 1, time, 2, secondRink),
      groupMatch("С", index + 1, time, 3, thirdRink),
    ]),
    match("quarter-1", "Четвертьфинал 1", ["09:56", "10:14"], 1, place("А", 2), place("С", 3)),
    match("quarter-2", "Четвертьфинал 2", ["09:56", "10:14"], 2, place("Б", 2), place("А", 3)),
    match("quarter-3", "Четвертьфинал 3", ["09:56", "10:14"], 3, place("С", 2), place("Б", 3)),
    match("semi-1", "Полуфинал 1", ["10:18", "10:36"], 1, place("Б", 1), winner("quarter-1")),
    match("semi-2", "Полуфинал 2", ["10:18", "10:36"], 2, place("С", 1), winner("quarter-2")),
    match("semi-3", "Полуфинал 3", ["10:18", "10:36"], 3, place("А", 1), winner("quarter-3")),
    ...cupRounds.flatMap(([time, first, second], index) => [
      match(`super-${index + 1}`, "Суперкубок", time, 1, winner(`semi-${first}`), winner(`semi-${second}`)),
      match(`small-${index + 1}`, "Малый кубок", time, 2, loser(`quarter-${first}`), loser(`quarter-${second}`)),
      match(`big-${index + 1}`, "Большой кубок", time, 3, loser(`semi-${first}`), loser(`semi-${second}`)),
    ]),
  ],
  placementStages: [
    { kind: "roundRobin", firstPlace: 1, matchIds: ["super-1", "super-2", "super-3"] },
    { kind: "roundRobin", firstPlace: 4, matchIds: ["big-1", "big-2", "big-3"] },
    { kind: "roundRobin", firstPlace: 7, matchIds: ["small-1", "small-2", "small-3"] },
  ],
};
