import { assert, beforeEach, test } from "vitest";
import { PHASE } from "../../../common/constants.ts";
import type { DraftPick } from "../../../common/types.ts";
import { resetCache, resetG } from "../../../test/helpers.ts";
import { idb } from "../../db/index.ts";
import { g, helpers } from "../../util/index.ts";
import { draft, team } from "../index.ts";

const NUM_TEAMS = 3;

const getPicks = async (season: number) => {
	return (await idb.cache.draftPicks.getAll()).filter(
		(dp: DraftPick) => dp.season === season,
	);
};

beforeEach(async () => {
	resetG();
	g.setWithoutSavingToDB("numTeams", NUM_TEAMS);
	g.setWithoutSavingToDB("numActiveTeams", NUM_TEAMS);
	g.setWithoutSavingToDB("numSeasonsFutureDraftPicks", 7);
	g.setWithoutSavingToDB("numDraftRounds", 2);
	g.setWithoutSavingToDB("phase", PHASE.REGULAR_SEASON);
	g.setWithoutSavingToDB("forfeitedDraftPicks", []);

	const teamsDefault = helpers.getTeamsDefault().slice(0, NUM_TEAMS);
	await resetCache({
		teams: teamsDefault.map(team.generate),
	});
});

test("generates picks for every team, round and season", async () => {
	await draft.genPicks();

	assert.strictEqual(
		(await idb.cache.draftPicks.getAll()).length,
		NUM_TEAMS * 2 * 7,
	);
});

test("does not generate forfeited picks", async () => {
	g.setWithoutSavingToDB("forfeitedDraftPicks", [
		{ originalTid: 0, season: 2019, round: 1, reason: "test" },
	]);

	await draft.genPicks();

	const picks = await getPicks(2019);
	assert.strictEqual(picks.length, NUM_TEAMS * 2 - 1);
	assert(!picks.some((dp) => dp.originalTid === 0 && dp.round === 1));
	assert(picks.some((dp) => dp.originalTid === 0 && dp.round === 2));
	assert(picks.some((dp) => dp.originalTid === 1 && dp.round === 1));
});

test("forfeits picks in a season that is generated later", async () => {
	// Currently generated seasons are 2016 to 2022, so 2023 does not exist yet
	g.setWithoutSavingToDB("forfeitedDraftPicks", [
		{ originalTid: 0, season: 2023, round: 1, reason: "test" },
	]);

	await draft.genPicks();
	assert.strictEqual((await getPicks(2023)).length, 0);

	// New season, so 2023 gets generated
	g.setWithoutSavingToDB("season", 2017);
	await draft.genPicks();

	const picks = await getPicks(2023);
	assert.strictEqual(picks.length, NUM_TEAMS * 2 - 1);
	assert(!picks.some((dp) => dp.originalTid === 0 && dp.round === 1));
});

test("deletes forfeited picks that already exist, even if they were traded", async () => {
	await draft.genPicks();

	const pick = (await getPicks(2020)).find(
		(dp) => dp.originalTid === 0 && dp.round === 1,
	);
	assert(pick);
	pick.tid = 2;
	await idb.cache.draftPicks.put(pick);

	g.setWithoutSavingToDB("forfeitedDraftPicks", [
		{ originalTid: 0, season: 2020, round: 1, reason: "test" },
	]);
	await draft.genPicks();

	const picks = await getPicks(2020);
	assert.strictEqual(picks.length, NUM_TEAMS * 2 - 1);
	assert(!picks.some((dp) => dp.dpid === pick.dpid));
});

test("only forfeits the exact team, season and round", async () => {
	g.setWithoutSavingToDB("forfeitedDraftPicks", [
		{ originalTid: 0, season: 2019, round: 1, reason: "test" },
		{ originalTid: 1, season: 2020, round: 2, reason: "test" },
	]);

	await draft.genPicks();

	assert.strictEqual(
		(await idb.cache.draftPicks.getAll()).length,
		NUM_TEAMS * 2 * 7 - 2,
	);
});
