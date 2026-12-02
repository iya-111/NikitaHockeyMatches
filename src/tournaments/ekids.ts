import { groupMatch, loser, match, place, winner, type Tournament } from "./model.js";

const groupRounds = [
  [["08:00", "08:15"], ["avto", "d13-4"], ["d13-3", "kedr"]],
  [["08:20", "08:35"], ["wings", "ice-style"], ["penguins", "sputnik"]],
  [["08:40", "08:55"], ["avto", "wings"], ["d13-3", "penguins"]],
  [["09:00", "09:15"], ["d13-4", "ice-style"], ["kedr", "sputnik"]],
  [["09:20", "09:35"], ["avto", "ice-style"], ["d13-3", "sputnik"]],
  [["09:40", "09:55"], ["d13-4", "wings"], ["kedr", "penguins"]],
] as const;

export const ekids: Tournament = {
  id: "ekids-2026-11-07",
  name: "EKIDS Hockey",
  date: "2026-11-07",
  icon: "🏒",
  nikitaTeamId: "d13-4",
  groups: [
    { id: "А", teams: [
      { id: "avto", name: "Авто-Спартаковец", city: "Екатеринбург" },
      { id: "d13-4", name: "D13-4", city: "Екатеринбург" },
      { id: "wings", name: "Красные Крылья", city: "Екатеринбург" },
      { id: "ice-style", name: "ICE STYLE", city: "Екатеринбург" },
    ] },
    { id: "Б", teams: [
      { id: "d13-3", name: "D13-3", city: "Екатеринбург" },
      { id: "kedr", name: "Кедр", city: "Новоуральск" },
      { id: "penguins", name: "Пингвины", city: "Екатеринбург" },
      { id: "sputnik", name: "Спутник", city: "Нижний Тагил" },
    ] },
  ],
  matches: [
    ...groupRounds.flatMap(([time, firstRink, secondRink], index) => [
      groupMatch("А", index + 1, time, 1, firstRink),
      groupMatch("Б", index + 1, time, 2, secondRink),
    ]),
    match("upper-a", "Полуфинал 1", ["10:10", "10:25"], 1, place("А", 1), place("Б", 2)),
    match("lower-a", "Стыковой матч 1", ["10:10", "10:25"], 2, place("А", 3), place("Б", 4)),
    match("upper-b", "Полуфинал 2", ["10:30", "10:45"], 1, place("Б", 1), place("А", 2)),
    match("lower-b", "Стыковой матч 2", ["10:30", "10:45"], 2, place("Б", 3), place("А", 4)),
    match("place-7", "Матч за 7-е место", ["10:50", "11:05"], 1, loser("lower-a"), loser("lower-b")),
    match("place-5", "Матч за 5-е место", ["10:50", "11:05"], 2, winner("lower-a"), winner("lower-b")),
    match("place-1", "Матч за 1-е место", ["11:10", "11:25"], 1, winner("upper-a"), winner("upper-b")),
    match("place-3", "Матч за 3-е место", ["11:10", "11:25"], 2, loser("upper-a"), loser("upper-b")),
  ],
  placementStages: [
    { kind: "placementMatch", firstPlace: 1, matchId: "place-1" },
    { kind: "placementMatch", firstPlace: 3, matchId: "place-3" },
    { kind: "placementMatch", firstPlace: 5, matchId: "place-5" },
    { kind: "placementMatch", firstPlace: 7, matchId: "place-7" },
  ],
};
