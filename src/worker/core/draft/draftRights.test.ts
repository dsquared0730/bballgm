import { assert, beforeEach, describe, test, vi } from "vitest";
import { PHASE, PLAYER } from "../../../common/constants.ts";
import { DEFAULT_LEVEL } from "../../../common/budgetLevels.ts";
import type { DraftPick, Player } from "../../../common/types.ts";
import { resetCache, resetG } from "../../../test/helpers.ts";
import { idb } from "../../db/index.ts";
import { g, helpers } from "../../util/index.ts";
import { draft, player, team } from "../index.ts";

const NUM_TEAMS = 3;

// Decisions that depend on chance go the same way every time. Only mocked around the code being tested, because generating players needs real random numbers.
const withRandom = async <T>(fn: () => Promise<T>) => {
	const spy = vi.spyOn(Math, "random").mockReturnValue(0.5);
	try {
		return await fn();
	} finally {
		spy.mockRestore();
	}
};

const selectPlayer = (...args: Parameters<typeof draft.selectPlayer>) =>
	withRandom(() => draft.selectPlayer(...args));

const autoSignDraftRights = () =>
	withRandom(() => draft.draftRights.autoSignDraftRights());

// Team 0 is the user's team
const makeProspect = async (overrides: Partial<Player> = {}) => {
	const p = player.generate(PLAYER.UNDRAFTED, 19, 2016, false, DEFAULT_LEVEL);
	await player.develop(p, 0);
	Object.assign(p, overrides);
	await idb.cache.players.add(p);
	return (await idb.cache.players.getAll()).at(-1)!;
};

const makePick = async (tid: number, round: number, pick: number) => {
	await idb.cache.draftPicks.add({
		tid,
		originalTid: tid,
		round,
		pick,
		season: g.get("season"),
	});
	return (await idb.cache.draftPicks.getAll()).at(-1) as DraftPick;
};

const getPlayer = async (pid: number) => {
	const p = await idb.cache.players.get(pid);
	assert(p);
	return p;
};

beforeEach(async () => {
	resetG();
	g.setWithoutSavingToDB("numTeams", NUM_TEAMS);
	g.setWithoutSavingToDB("numActiveTeams", NUM_TEAMS);
	g.setWithoutSavingToDB("numDraftRounds", 2);
	g.setWithoutSavingToDB("phase", PHASE.DRAFT);
	g.setWithoutSavingToDB("salaryCapType", "soft");
	g.setWithoutSavingToDB("nbaStyleRules", true);

	const teamsDefault = helpers.getTeamsDefault().slice(0, NUM_TEAMS);
	await resetCache({
		teams: teamsDefault.map(team.generate),
		teamSeasons: teamsDefault.map((t) => team.genSeasonRow(t)),
	});
});

describe("drafting with draft rights", () => {
	test("the user can hold a pick's rights instead of signing him", async () => {
		const p = await makeProspect();
		const dp = await makePick(0, 1, 5);
		await selectPlayer(dp, p.pid, { holdRights: true });

		const p2 = await getPlayer(p.pid);
		assert.strictEqual(p2.tid, PLAYER.DRAFT_RIGHTS);
		assert.deepStrictEqual(p2.rights, { tid: 0, year: 2016 });
		assert.strictEqual(p2.draft.tid, 0);
		assert(p2.contract.amount > 0);

		// Not on the payroll, but a first round pick takes up cap space
		assert.strictEqual(await team.getPayroll(0), 0);
		assert.strictEqual(await team.getCapHold(0), p2.contract.amount);
		assert.strictEqual(await team.getPayrollWithHolds(0), p2.contract.amount);
		assert.strictEqual(await team.getCapHold(1), 0);

		// The pick was used
		assert.strictEqual((await idb.cache.draftPicks.getAll()).length, 0);
	});

	test("the user's pick is signed by default", async () => {
		const p = await makeProspect();
		const dp = await makePick(0, 1, 5);
		await selectPlayer(dp, p.pid);

		const p2 = await getPlayer(p.pid);
		assert.strictEqual(p2.tid, 0);
		assert.strictEqual(p2.rights, undefined);
		assert(p2.contract.rookie);
	});

	test("a second round pick held by the user has no cap hold", async () => {
		const p = await makeProspect();
		const dp = await makePick(0, 2, 5);
		await selectPlayer(dp, p.pid, { holdRights: true });

		assert.strictEqual((await getPlayer(p.pid)).tid, PLAYER.DRAFT_RIGHTS);
		assert.strictEqual(await team.getCapHold(0), 0);
	});

	test("a player still under a foreign contract can't be signed, and has no cap hold", async () => {
		const p = await makeProspect({ intlContract: { through: 2018 } });
		const dp = await makePick(0, 1, 5);
		await selectPlayer(dp, p.pid);

		const p2 = await getPlayer(p.pid);
		assert.strictEqual(p2.tid, PLAYER.DRAFT_RIGHTS);
		assert.strictEqual(p2.rights?.tid, 0);
		assert.strictEqual(await team.getCapHold(0), 0);
	});

	test("a foreign contract that ends this season does not stop him from signing", async () => {
		const p = await makeProspect({ intlContract: { through: 2016 } });
		const dp = await makePick(0, 1, 5);
		await selectPlayer(dp, p.pid);

		assert.strictEqual((await getPlayer(p.pid)).tid, 0);
	});

	test("an AI team signs its first round pick", async () => {
		const p = await makeProspect();
		const dp = await makePick(1, 1, 5);
		await selectPlayer(dp, p.pid);

		const p2 = await getPlayer(p.pid);
		assert.strictEqual(p2.tid, 1);
		assert(p2.contract.rookie);
	});

	test("an AI team does not sign a second round pick it has no use for, and may hold or release him", async () => {
		// Full roster of much better players
		const roster = [];
		for (let i = 0; i < g.get("maxRosterSize"); i++) {
			const rp = player.generate(1, 27, 2010, false, DEFAULT_LEVEL);
			await player.develop(rp, 0);
			rp.ratings[0].ovr = 70;
			rp.ratings[0].pot = 70;
			roster.push(rp);
		}
		await idb.cache.players.addAll(roster);

		// Weak prospect, and the random number is 0.5
		const p = await makeProspect();
		p.ratings[0].ovr = 30;
		p.ratings[0].pot = 35;
		await idb.cache.players.put(p);
		const dp = await makePick(1, 2, 20);
		await selectPlayer(dp, p.pid);

		const p2 = await getPlayer(p.pid);
		assert.notStrictEqual(p2.tid, 1);
		// Not worth holding either, so he is let go
		assert.strictEqual(p2.tid, PLAYER.FREE_AGENT);
	});

	test("nothing changes without NBA-style rules", async () => {
		g.setWithoutSavingToDB("nbaStyleRules", false);
		const p = await makeProspect({ intlContract: { through: 2018 } });
		const dp = await makePick(0, 1, 5);
		await selectPlayer(dp, p.pid, { holdRights: true });

		assert.strictEqual((await getPlayer(p.pid)).tid, 0);
	});

	test("nothing changes with a hard cap", async () => {
		g.setWithoutSavingToDB("salaryCapType", "hard");
		const p = await makeProspect({ intlContract: { through: 2018 } });
		const dp = await makePick(0, 1, 5);
		await selectPlayer(dp, p.pid, { holdRights: true });

		assert.notStrictEqual((await getPlayer(p.pid)).tid, PLAYER.DRAFT_RIGHTS);
	});
});

describe("holding and using draft rights", () => {
	const holdPick = async (tid: number, round: number, pick = 5) => {
		const p = await makeProspect();
		const dp = await makePick(tid, round, pick);
		await selectPlayer(dp, p.pid, { holdRights: true });
		return getPlayer(p.pid);
	};

	test("signing puts him on the roster at the rookie scale and removes the cap hold", async () => {
		const p = await holdPick(0, 1);
		const amount = p.contract.amount;
		await draft.draftRights.signDraftRights(p);

		const p2 = await getPlayer(p.pid);
		assert.strictEqual(p2.tid, 0);
		assert.strictEqual(p2.rights, undefined);
		assert.strictEqual(p2.contract.amount, amount);
		assert(p2.contract.rookie);
		assert(p2.contract.exp > g.get("season"));
		assert.strictEqual(await team.getPayroll(0), amount);
		assert.strictEqual(await team.getCapHold(0), 0);
	});

	test("renouncing sends him to free agency", async () => {
		const p = await holdPick(0, 1);
		await draft.draftRights.renounceDraftRights(p);

		const p2 = await getPlayer(p.pid);
		assert.strictEqual(p2.tid, PLAYER.FREE_AGENT);
		assert.strictEqual(p2.rights, undefined);
		assert.strictEqual(await team.getCapHold(0), 0);
	});

	test("rights run out one year after the draft", async () => {
		const p = await holdPick(0, 2);

		// Same season, nothing happens
		await draft.draftRights.lapseDraftRights();
		assert.strictEqual((await getPlayer(p.pid)).tid, PLAYER.DRAFT_RIGHTS);

		// A year later
		g.setWithoutSavingToDB("season", 2017);
		await draft.draftRights.lapseDraftRights();
		assert.strictEqual((await getPlayer(p.pid)).tid, PLAYER.FREE_AGENT);
	});

	test("rights to a player under a foreign contract last until the year after it ends", async () => {
		const p = await makeProspect({ intlContract: { through: 2018 } });
		const dp = await makePick(0, 1, 5);
		await selectPlayer(dp, p.pid);

		for (const season of [2017, 2018]) {
			g.setWithoutSavingToDB("season", season);
			await draft.draftRights.lapseDraftRights();
			assert.strictEqual(
				(await getPlayer(p.pid)).tid,
				PLAYER.DRAFT_RIGHTS,
				String(season),
			);
		}

		g.setWithoutSavingToDB("season", 2019);
		await draft.draftRights.lapseDraftRights();
		assert.strictEqual((await getPlayer(p.pid)).tid, PLAYER.FREE_AGENT);
	});

	test("AI teams sign players they hold once they are free, but not before", async () => {
		const p = await makeProspect({ intlContract: { through: 2017 } });
		const dp = await makePick(1, 1, 5);
		await selectPlayer(dp, p.pid);
		assert.strictEqual((await getPlayer(p.pid)).tid, PLAYER.DRAFT_RIGHTS);

		// Still playing abroad through next season
		g.setWithoutSavingToDB("phase", PHASE.RESIGN_PLAYERS);
		await autoSignDraftRights();
		assert.strictEqual((await getPlayer(p.pid)).tid, PLAYER.DRAFT_RIGHTS);

		// His contract ended
		g.setWithoutSavingToDB("season", 2017);
		await autoSignDraftRights();
		assert.strictEqual((await getPlayer(p.pid)).tid, 1);
	});

	test("the user's players are never signed automatically", async () => {
		const p = await makeProspect({ intlContract: { through: 2016 } });
		p.tid = PLAYER.DRAFT_RIGHTS;
		p.rights = { tid: 0, year: 2016 };
		p.draft.round = 1;
		await idb.cache.players.put(p);

		g.setWithoutSavingToDB("phase", PHASE.RESIGN_PLAYERS);
		await autoSignDraftRights();
		assert.strictEqual((await getPlayer(p.pid)).tid, PLAYER.DRAFT_RIGHTS);
	});
});
