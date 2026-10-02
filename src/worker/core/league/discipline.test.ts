import { assert, beforeEach, describe, expect, test } from "vitest";
import { PHASE } from "../../../common/constants.ts";
import { resetCache, resetG } from "../../../test/helpers.ts";
import { idb } from "../../db/index.ts";
import { g, helpers } from "../../util/index.ts";
import { draft, league, team } from "../index.ts";
import { fineTeam, forfeitDraftPicks } from "./discipline.ts";

const NUM_TEAMS = 3;

beforeEach(async () => {
	resetG();
	g.setWithoutSavingToDB("numTeams", NUM_TEAMS);
	g.setWithoutSavingToDB("numActiveTeams", NUM_TEAMS);
	g.setWithoutSavingToDB("numSeasonsFutureDraftPicks", 7);
	g.setWithoutSavingToDB("numDraftRounds", 2);
	g.setWithoutSavingToDB("phase", PHASE.REGULAR_SEASON);

	const teamsDefault = helpers.getTeamsDefault().slice(0, NUM_TEAMS);
	await resetCache({
		teams: teamsDefault.map(team.generate),
		teamSeasons: teamsDefault.map((t) => team.genSeasonRow(t)),
	});

	await draft.genPicks();
});

describe("forfeitDraftPicks", () => {
	test("removes existing picks, remembers future ones, and logs an event", async () => {
		const numPicksBefore = (await idb.cache.draftPicks.getAll()).length;

		// 2016 to 2022 exist, 2023 does not yet
		await forfeitDraftPicks(
			[2019, 2020, 2021, 2022, 2023].map((season) => ({
				originalTid: 0,
				season,
				round: 1,
			})),
			"Salary cap circumvention",
		);

		const picks = await idb.cache.draftPicks.getAll();
		assert.strictEqual(picks.length, numPicksBefore - 4);
		assert(
			!picks.some(
				(dp) =>
					dp.originalTid === 0 &&
					dp.round === 1 &&
					typeof dp.season === "number" &&
					dp.season >= 2019,
			),
		);
		// Second round picks and other teams are untouched
		assert(
			picks.some(
				(dp) => dp.originalTid === 0 && dp.round === 2 && dp.season === 2019,
			),
		);
		assert(
			picks.some(
				(dp) => dp.originalTid === 1 && dp.round === 1 && dp.season === 2019,
			),
		);

		assert.strictEqual(g.get("forfeitedDraftPicks").length, 5);
		assert.strictEqual(
			g.get("forfeitedDraftPicks")[0]!.reason,
			"Salary cap circumvention",
		);

		// 2023 is created once the season rolls over, and is still forfeited
		g.setWithoutSavingToDB("season", 2017);
		await draft.genPicks();
		assert(
			!(await idb.cache.draftPicks.getAll()).some(
				(dp) => dp.originalTid === 0 && dp.round === 1 && dp.season === 2023,
			),
		);

		const events = await idb.cache.events.getAll();
		assert.strictEqual(events.length, 1);
		assert.strictEqual(events[0]!.type, "discipline");
		assert(events[0]!.text?.includes("2019 to 2023 1st round picks"));
		assert(events[0]!.text?.includes("Salary cap circumvention"));
	});

	test("does not duplicate picks that are already forfeited", async () => {
		const pick = { originalTid: 0, season: 2019, round: 1 };
		await forfeitDraftPicks([pick], "first");
		await forfeitDraftPicks([pick], "second");

		assert.strictEqual(g.get("forfeitedDraftPicks").length, 1);
		assert.strictEqual(g.get("forfeitedDraftPicks")[0]!.reason, "first");
		assert.strictEqual((await idb.cache.events.getAll()).length, 1);
	});

	test("rejects invalid picks", async () => {
		const valid = { originalTid: 0, season: 2019, round: 1 };
		for (const invalid of [
			{ ...valid, originalTid: 99 },
			{ ...valid, season: 2010 },
			{ ...valid, round: 0 },
			{ ...valid, round: 3 },
		]) {
			await expect(forfeitDraftPicks([invalid], "test")).rejects.toThrow();
		}
		assert.strictEqual(g.get("forfeitedDraftPicks").length, 0);
	});

	test("escapes the reason in the event text", async () => {
		await forfeitDraftPicks(
			[{ originalTid: 0, season: 2019, round: 1 }],
			"<script>alert(1)</script>",
		);
		const events = await idb.cache.events.getAll();
		assert(!events[0]!.text?.includes("<script>"));
	});
});

describe("fineTeam", () => {
	test("takes the fine out of the team's cash and logs an event", async () => {
		const before = await idb.cache.teamSeasons.indexGet(
			"teamSeasonsByTidSeason",
			[1, g.get("season")],
		);
		assert(before);
		const cashBefore = before.cash;

		await fineTeam({ tid: 1, amount: 5000, reason: "Tampering" });

		const after = await idb.cache.teamSeasons.indexGet(
			"teamSeasonsByTidSeason",
			[1, g.get("season")],
		);
		assert.strictEqual(after!.cash, cashBefore - 5000);

		const events = await idb.cache.events.getAll();
		assert.strictEqual(events.length, 1);
		assert.strictEqual(events[0]!.type, "discipline");
	});
});

describe("NBA-style rules and the number of tradable pick seasons", () => {
	test("turning the rules on raises it to 7", async () => {
		g.setWithoutSavingToDB("numSeasonsFutureDraftPicks", 4);
		await league.setGameAttributes({ nbaStyleRules: true });
		assert.strictEqual(g.get("numSeasonsFutureDraftPicks"), 7);
	});

	test("does not lower it if it is already higher", async () => {
		g.setWithoutSavingToDB("numSeasonsFutureDraftPicks", 10);
		await league.setGameAttributes({ nbaStyleRules: true });
		assert.strictEqual(g.get("numSeasonsFutureDraftPicks"), 10);
	});

	test("respects a value set at the same time", async () => {
		g.setWithoutSavingToDB("numSeasonsFutureDraftPicks", 4);
		await league.setGameAttributes({
			nbaStyleRules: true,
			numSeasonsFutureDraftPicks: 5,
		});
		assert.strictEqual(g.get("numSeasonsFutureDraftPicks"), 5);
	});

	test("can be lowered again after the rules are on", async () => {
		await league.setGameAttributes({ nbaStyleRules: true });
		await league.setGameAttributes({ numSeasonsFutureDraftPicks: 4 });
		assert.strictEqual(g.get("numSeasonsFutureDraftPicks"), 4);
	});
});
