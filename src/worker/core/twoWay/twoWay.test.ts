import { assert, beforeEach, describe, test, vi } from "vitest";
import { PHASE, PLAYER } from "../../../common/constants.ts";
import { DEFAULT_LEVEL } from "../../../common/budgetLevels.ts";
import type { DraftPick, Player } from "../../../common/types.ts";
import { resetCache, resetG } from "../../../test/helpers.ts";
import { idb } from "../../db/index.ts";
import { g, helpers } from "../../util/index.ts";
import { draft, player, team } from "../index.ts";
import filterTwoWayAvailability from "../game/filterTwoWayAvailability.ts";
import {
	runUndraftedWindow,
	startUndraftedWindow,
} from "../freeAgents/undraftedWindow.ts";
import {
	convertTwoWayToStandard,
	countStandard,
	getTwoWayContract,
	signTwoWay,
} from "./index.ts";

const NUM_TEAMS = 3;

// Salaries in thousands of dollars
const makePlayer = async ({
	tid,
	age = 22,
	ovr,
	pot,
	stats = [],
	twoWay,
}: {
	tid: number;
	age?: number;
	ovr?: number;
	pot?: number;
	stats?: { season: number; gp: number; playoffs?: boolean; tid?: number }[];
	twoWay?: boolean;
}) => {
	const p = player.generate(tid, age, 2016, false, DEFAULT_LEVEL);
	await player.develop(p, 0);
	if (ovr !== undefined) {
		p.ratings[0].ovr = ovr;
	}
	if (pot !== undefined) {
		p.ratings[0].pot = pot;
	}
	p.stats = stats.map((row) => ({
		playoffs: false,
		// Stats are always from time on a team
		tid: tid >= 0 ? tid : 0,
		...row,
	})) as any;
	p.contract = twoWay
		? { amount: 600, exp: 2018, twoWay: true }
		: { amount: 1500, exp: 2018 };
	await idb.cache.players.add(p);
	return (await idb.cache.players.getAll()).at(-1)!;
};

// Run something that should fail, and return the error
const getError = async (fn: () => Promise<unknown>) => {
	try {
		await fn();
	} catch (error_) {
		return error_ as Error;
	}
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
	g.setWithoutSavingToDB("phase", PHASE.REGULAR_SEASON);
	g.setWithoutSavingToDB("salaryCapType", "soft");
	g.setWithoutSavingToDB("nbaStyleRules", true);
	g.setWithoutSavingToDB("maxTwoWayPlayers", 3);
	g.setWithoutSavingToDB("maxRosterSize", 15);
	g.setWithoutSavingToDB("minRosterSize", 1);

	const teamsDefault = helpers.getTeamsDefault().slice(0, NUM_TEAMS);
	await resetCache({
		teams: teamsDefault.map(team.generate),
		teamSeasons: teamsDefault.map((t) => team.genSeasonRow(t)),
	});
});

describe("two-way contracts", () => {
	test("pay half the minimum contract, for the right seasons", () => {
		const half = g.get("minContract") / 2;

		// During the season, a one year contract is just this season
		assert.deepStrictEqual(getTwoWayContract(1, PHASE.REGULAR_SEASON), {
			amount: half,
			exp: 2016,
			twoWay: true,
		});
		assert.strictEqual(getTwoWayContract(2, PHASE.REGULAR_SEASON).exp, 2017);

		// In the offseason, they start next season
		assert.strictEqual(getTwoWayContract(1, PHASE.FREE_AGENCY).exp, 2017);
		assert.strictEqual(getTwoWayContract(2, PHASE.FREE_AGENCY).exp, 2018);
	});

	test("signing one puts a flagged contract on the roster, with no salary", async () => {
		const p = await makePlayer({ tid: PLAYER.FREE_AGENT });
		await signTwoWay(p, 1, 2);

		const p2 = await getPlayer(p.pid);
		assert.strictEqual(p2.tid, 1);
		assert.strictEqual(p2.contract.twoWay, true);
		assert.strictEqual(p2.contract.amount, g.get("minContract") / 2);
		assert.strictEqual(await team.getPayroll(1), 0);
		assert.deepStrictEqual(await team.getContracts(1), []);
	});

	test("a standard contract counts, a two-way contract doesn't", async () => {
		await makePlayer({ tid: 1 });
		await makePlayer({ tid: 1, twoWay: true });
		assert.strictEqual(await team.getPayroll(1), 1500);

		const players = await idb.cache.players.indexGetAll("playersByTid", 1);
		assert.strictEqual(countStandard(players), 1);
	});

	test("only players through their fourth season are eligible", async () => {
		const seasons = (n: number) =>
			Array.from({ length: n }, (_, i) => ({ season: 2015 - i, gp: 30 }));

		const rookie = await makePlayer({ tid: PLAYER.FREE_AGENT });
		await signTwoWay(rookie, 1, 2);

		// Three seasons before this one, so this is his fourth
		const fourth = await makePlayer({
			tid: PLAYER.FREE_AGENT,
			stats: seasons(3),
		});
		await signTwoWay(fourth, 1, 1);

		// Four seasons already played
		const veteran = await makePlayer({
			tid: PLAYER.FREE_AGENT,
			stats: seasons(4),
		});
		const error = await getError(() => signTwoWay(veteran, 1, 1));
		assert(error);
		assert(error.message.includes("fourth NBA season"));
	});

	test("two years can't run into a fifth season", async () => {
		const p = await makePlayer({
			tid: PLAYER.FREE_AGENT,
			stats: [
				{ season: 2013, gp: 30 },
				{ season: 2014, gp: 30 },
				{ season: 2015, gp: 30 },
			],
		});
		const error = await getError(() => signTwoWay(p, 1, 2));
		assert(error);
		await signTwoWay(p, 1, 1);
	});

	test("a team can't go over the two-way limit", async () => {
		for (let i = 0; i < 3; i++) {
			await signTwoWay(await makePlayer({ tid: PLAYER.FREE_AGENT }), 1, 1);
		}

		const error = await getError(async () =>
			signTwoWay(await makePlayer({ tid: PLAYER.FREE_AGENT }), 1, 1),
		);
		assert(error);
		assert(error.message.includes("maximum number of two-way"));
	});

	test("not available without NBA-style rules", async () => {
		g.setWithoutSavingToDB("nbaStyleRules", false);
		const error = await getError(async () =>
			signTwoWay(await makePlayer({ tid: PLAYER.FREE_AGENT }), 1, 1),
		);
		assert(error);
	});

	test("converting makes it a standard contract with salary", async () => {
		const p = await makePlayer({ tid: 1, twoWay: true });
		await convertTwoWayToStandard(p);

		const p2 = await getPlayer(p.pid);
		assert.strictEqual(p2.contract.twoWay, undefined);
		assert.strictEqual(p2.contract.amount, g.get("minContract"));
		assert.strictEqual(await team.getPayroll(1), g.get("minContract"));
	});

	test("can't convert with a full standard roster", async () => {
		for (let i = 0; i < 15; i++) {
			await makePlayer({ tid: 1 });
		}
		const p = await makePlayer({ tid: 1, twoWay: true });

		const error = await getError(() => convertTwoWayToStandard(p));
		assert(error);
		assert.strictEqual((await getPlayer(p.pid)).contract.twoWay, true);
	});

	test("releasing one costs nothing and removes the flag", async () => {
		const p = await makePlayer({ tid: 1, twoWay: true });
		await player.release(p, false);

		const p2 = await getPlayer(p.pid);
		assert.strictEqual(p2.tid, PLAYER.FREE_AGENT);
		assert.strictEqual(p2.contract.twoWay, undefined);
		assert.strictEqual((await idb.cache.releasedPlayers.getAll()).length, 0);
	});
});

describe("roster limits with two-way contracts", () => {
	test("AI teams drop two-way players beyond the limit, worst first", async () => {
		const twoWayPlayers = [];
		for (const ovr of [30, 40, 50, 60, 70]) {
			twoWayPlayers.push(await makePlayer({ tid: 1, ovr, twoWay: true }));
		}
		await makePlayer({ tid: 1 });

		await team.checkRosterSizes("other");

		const remaining = (
			await idb.cache.players.indexGetAll("playersByTid", 1)
		).filter((p) => p.contract.twoWay);
		assert.strictEqual(remaining.length, 3);

		const released = [];
		for (const p of twoWayPlayers) {
			if ((await getPlayer(p.pid)).tid === PLAYER.FREE_AGENT) {
				released.push(p);
			}
		}
		assert.strictEqual(released.length, 2);
		assert.deepStrictEqual(
			released.map((p) => p.ratings[0].ovr).sort((a, b) => a - b),
			[30, 40],
		);
	});

	test("the user is told, not auto-fixed", async () => {
		for (let i = 0; i < 4; i++) {
			await makePlayer({ tid: 0, twoWay: true });
		}
		await makePlayer({ tid: 0 });

		const error = await team.checkRosterSizes("user");
		assert(error);
		assert(error.includes("two-way"));
		assert.strictEqual(
			(await idb.cache.players.indexGetAll("playersByTid", 0)).length,
			5,
		);
	});

	test("two-way players don't count toward the standard roster maximum", async () => {
		for (let i = 0; i < 15; i++) {
			await makePlayer({ tid: 0 });
		}
		for (let i = 0; i < 3; i++) {
			await makePlayer({ tid: 0, twoWay: true });
		}

		assert.strictEqual(await team.checkRosterSizes("user"), undefined);
	});
});

describe("games a two-way player can be active for", () => {
	const gp = (n: number) => [{ season: 2016, gp: n }];

	test("a player under 50 games plays", async () => {
		const p = await makePlayer({ tid: 1, twoWay: true, stats: gp(49) });
		for (let i = 0; i < 15; i++) {
			await makePlayer({ tid: 1 });
		}
		const players = await idb.cache.players.indexGetAll("playersByTid", 1);
		assert(filterTwoWayAvailability(players).some((p2) => p2.pid === p.pid));
	});

	test("a player who used 50 games is out", async () => {
		const p = await makePlayer({ tid: 1, twoWay: true, stats: gp(50) });
		const p2 = await makePlayer({ tid: 1, twoWay: true, stats: gp(10) });
		for (let i = 0; i < 15; i++) {
			await makePlayer({ tid: 1 });
		}
		const available = filterTwoWayAvailability(
			await idb.cache.players.indexGetAll("playersByTid", 1),
		);
		assert(!available.some((p3) => p3.pid === p.pid));
		assert(available.some((p3) => p3.pid === p2.pid));
	});

	test("games from earlier seasons, playoffs, or other teams don't count", async () => {
		const p = await makePlayer({
			tid: 1,
			twoWay: true,
			stats: [
				{ season: 2015, gp: 50 },
				{ season: 2016, gp: 20, playoffs: true },
				{ season: 2016, gp: 49, tid: 2 },
			],
		});
		const available = filterTwoWayAvailability([await getPlayer(p.pid)]);
		assert.strictEqual(available.length, 1);
	});

	test("a team short of 15 standard players is limited to 90 two-way games combined", async () => {
		const a = await makePlayer({ tid: 1, twoWay: true, stats: gp(45) });
		const b = await makePlayer({ tid: 1, twoWay: true, stats: gp(45) });
		for (let i = 0; i < 12; i++) {
			await makePlayer({ tid: 1 });
		}

		const players = await idb.cache.players.indexGetAll("playersByTid", 1);
		const available = filterTwoWayAvailability(players);
		assert(!available.some((p) => p.pid === a.pid || p.pid === b.pid));

		// With a full roster there is no combined limit
		for (let i = 0; i < 3; i++) {
			await makePlayer({ tid: 1 });
		}
		const full = filterTwoWayAvailability(
			await idb.cache.players.indexGetAll("playersByTid", 1),
		);
		assert(full.some((p) => p.pid === a.pid));
		assert(full.some((p) => p.pid === b.pid));
	});

	test("two-way players can't play in the playoffs", async () => {
		g.setWithoutSavingToDB("phase", PHASE.PLAYOFFS);
		const p = await makePlayer({ tid: 1, twoWay: true, stats: gp(10) });
		const standard = await makePlayer({ tid: 1 });

		const available = filterTwoWayAvailability([
			await getPlayer(p.pid),
			await getPlayer(standard.pid),
		]);
		assert.deepStrictEqual(
			available.map((p2) => p2.pid),
			[standard.pid],
		);
	});

	test("nothing is filtered without two-way contracts enabled", async () => {
		g.setWithoutSavingToDB("maxTwoWayPlayers", 0);
		const p = await makePlayer({ tid: 1, twoWay: true, stats: gp(60) });
		assert.strictEqual(
			filterTwoWayAvailability([await getPlayer(p.pid)]).length,
			1,
		);
	});
});

describe("drafting to a two-way contract", () => {
	test("an AI team gives a second round pick with upside a two-way deal when its roster is full", async () => {
		g.setWithoutSavingToDB("phase", PHASE.DRAFT);
		g.setWithoutSavingToDB("numDraftRounds", 2);
		for (let i = 0; i < 15; i++) {
			await makePlayer({ tid: 1, ovr: 70, pot: 70, age: 27 });
		}

		const prospect = player.generate(
			PLAYER.UNDRAFTED,
			19,
			2016,
			false,
			DEFAULT_LEVEL,
		);
		await player.develop(prospect, 0);
		prospect.ratings[0].ovr = 45;
		prospect.ratings[0].pot = 80;
		await idb.cache.players.add(prospect);
		const pid = (await idb.cache.players.getAll()).at(-1)!.pid;

		await idb.cache.draftPicks.add({
			tid: 1,
			originalTid: 1,
			round: 2,
			pick: 5,
			season: 2016,
		});
		const dp = (await idb.cache.draftPicks.getAll()).at(-1) as DraftPick;

		const spy = vi.spyOn(Math, "random").mockReturnValue(0.5);
		try {
			await draft.selectPlayer(dp, pid);
		} finally {
			spy.mockRestore();
		}

		const p = (await getPlayer(pid)) as Player;
		assert.strictEqual(p.tid, 1);
		assert.strictEqual(p.contract.twoWay, true);
		assert.strictEqual(await team.getPayroll(1), 15 * 1500);
	});
});

describe("undrafted free agent window", () => {
	const makeUndrafted = async (tid: number, ovr: number, pot: number) => {
		const p = player.generate(tid, 20, 2016, false, DEFAULT_LEVEL);
		await player.develop(p, 0);
		p.ratings[0].ovr = ovr;
		p.ratings[0].pot = pot;
		await idb.cache.players.add(p);
		return (await idb.cache.players.getAll()).at(-1)!;
	};

	test("undrafted players become free agents at the minimum right after the draft", async () => {
		g.setWithoutSavingToDB("phase", PHASE.AFTER_DRAFT);
		const undrafted = await makeUndrafted(PLAYER.UNDRAFTED, 45, 55);
		const nextYear = player.generate(
			PLAYER.UNDRAFTED,
			18,
			2017,
			false,
			DEFAULT_LEVEL,
		);
		await idb.cache.players.add(nextYear);

		await startUndraftedWindow();

		const p = await getPlayer(undrafted.pid);
		assert.strictEqual(p.tid, PLAYER.FREE_AGENT);
		assert.strictEqual(p.contract.amount, g.get("minContract"));

		// Next year's class waits
		const others = (await idb.cache.players.getAll()).filter(
			(p2) => p2.draft.year === 2017,
		);
		assert.strictEqual(others[0]!.tid, PLAYER.UNDRAFTED);
	});

	test("does nothing without NBA-style rules", async () => {
		g.setWithoutSavingToDB("nbaStyleRules", false);
		const undrafted = await makeUndrafted(PLAYER.UNDRAFTED, 45, 55);
		await startUndraftedWindow();
		assert.strictEqual((await getPlayer(undrafted.pid)).tid, PLAYER.UNDRAFTED);
	});

	test("AI teams sign them within their roster and two-way limits, and the user's team doesn't", async () => {
		g.setWithoutSavingToDB("phase", PHASE.RESIGN_PLAYERS);
		const candidates = [];
		for (let i = 0; i < 40; i++) {
			candidates.push(await makeUndrafted(PLAYER.FREE_AGENT, 50, 60));
		}

		await runUndraftedWindow();

		const all = await idb.cache.players.getAll();
		const signed = all.filter((p) => p.tid >= 0);
		assert(signed.length > 0);
		assert(signed.every((p) => p.tid === 1 || p.tid === 2));

		for (const tid of [1, 2]) {
			const onTeam = all.filter((p) => p.tid === tid);
			const twoWay = onTeam.filter((p) => p.contract.twoWay);
			assert(onTeam.length - twoWay.length <= 15, `team ${tid} standard`);
			assert(twoWay.length <= 3, `team ${tid} two-way`);
		}

		// Everyone who signed got either a two-way or minimum contract
		for (const p of signed) {
			assert(
				p.contract.twoWay
					? p.contract.amount === g.get("minContract") / 2
					: p.contract.amount === g.get("minContract"),
			);
		}
	});

	test("with no room left, nobody signs", async () => {
		g.setWithoutSavingToDB("phase", PHASE.RESIGN_PLAYERS);
		for (const tid of [1, 2]) {
			for (let i = 0; i < 15; i++) {
				await makePlayer({ tid });
			}
			for (let i = 0; i < 3; i++) {
				await makePlayer({ tid, twoWay: true });
			}
		}
		const candidate = await makeUndrafted(PLAYER.FREE_AGENT, 60, 70);

		await runUndraftedWindow();

		assert.strictEqual((await getPlayer(candidate.pid)).tid, PLAYER.FREE_AGENT);
	});
});
