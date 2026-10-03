import { assert, beforeEach, describe, test } from "vitest";
import { DEFAULT_LEVEL } from "../../../common/budgetLevels.ts";
import type { TradeTeams } from "../../../common/types.ts";
import { mockIDBLeague, resetCache, resetG } from "../../../test/helpers.ts";
import { idb } from "../../db/index.ts";
import { g, helpers } from "../../util/index.ts";
import { player, team, trade } from "../index.ts";

const NUM_TEAMS = 3;

// With a salary cap of 100000, the NBA ratios give a first apron of 126700 and a second apron of 134400
const SALARY_CAP = 100000;

// Salaries are in thousands of dollars, one list per team. Returns the pids for each team.
const setup = async (salaries: number[][]) => {
	resetG();
	idb.league = mockIDBLeague();
	g.setWithoutSavingToDB("numTeams", NUM_TEAMS);
	g.setWithoutSavingToDB("numActiveTeams", NUM_TEAMS);
	g.setWithoutSavingToDB("salaryCap", SALARY_CAP);
	g.setWithoutSavingToDB("salaryCapType", "soft");
	g.setWithoutSavingToDB("nbaStyleRules", true);

	const players = [];
	for (const [tid, teamSalaries] of salaries.entries()) {
		for (const amount of teamSalaries) {
			const p = player.generate(tid, 30, 2014, true, DEFAULT_LEVEL);
			p.contract.amount = amount;
			p.contract.exp = 2020;
			players.push(p);
		}
	}

	const teamsDefault = helpers.getTeamsDefault().slice(0, NUM_TEAMS);
	await resetCache({
		players,
		teams: teamsDefault.map(team.generate),
	});

	const pids: number[][] = [];
	for (let tid = 0; tid < salaries.length; tid++) {
		const teamPlayers = await idb.cache.players.indexGetAll(
			"playersByTid",
			tid,
		);
		// Same order as salaries
		pids.push(teamPlayers.sort((a, b) => a.pid - b.pid).map((p) => p.pid));
	}
	return pids;
};

const makeTrade = (
	pids0: number[],
	pids1: number[],
	dpids0: number[] = [],
	dpids1: number[] = [],
): TradeTeams => [
	{ tid: 0, pids: pids0, pidsExcluded: [], dpids: dpids0, dpidsExcluded: [] },
	{ tid: 1, pids: pids1, pidsExcluded: [], dpids: dpids1, dpidsExcluded: [] },
];

describe("apron trade rules", () => {
	let pids: number[][];

	beforeEach(async () => {
		// Team 0 starts at 180000, above both aprons. Team 1 is at the salary cap.
		pids = await setup([
			[50000, 40000, 50000, 40000],
			[60000, 30000, 10000],
		]);
	});

	test("second apron team cannot take back more than it sends out", async () => {
		// Team 0 ends at 190000
		const s = await trade.summary(makeTrade([pids[0]![0]!], [pids[1]![0]!]));
		assert.strictEqual(s.warnings.length, 1);
		assert(s.warnings[0]!.includes("second apron"));
	});

	test("second apron team cannot aggregate salaries to take back more than its largest outgoing salary", async () => {
		// Sending 50000 and 40000 for 60000. That is less than the 90000 sent out, but more than the largest single salary.
		const s = await trade.summary(
			makeTrade([pids[0]![0]!, pids[0]![1]!], [pids[1]![0]!]),
		);
		assert(s.warnings.some((warning) => warning.includes("combine")));
	});

	test("second apron team can make a trade that sends out at least as much as it takes back", async () => {
		const s = await trade.summary(
			makeTrade([pids[0]![0]!], [pids[1]![1]!, pids[1]![2]!]),
		);
		assert.deepStrictEqual(s.warnings, []);
	});

	test("says the team sends no salary instead of showing Infinity%", async () => {
		// Team 1 goes from 100000 to 150000, which is over the cap and the first apron, without sending any salary out
		const s = await trade.summary(makeTrade([pids[0]![0]!], []));
		assert.strictEqual(s.warnings.length, 2);
		for (const warning of s.warnings) {
			assert(!warning.includes("Infinity"), warning);
			assert(warning.includes("it sends no salary"), warning);
		}
	});

	test("no apron restrictions when NBA-style rules are off", async () => {
		g.setWithoutSavingToDB("nbaStyleRules", false);
		const s = await trade.summary(makeTrade([pids[0]![0]!], [pids[1]![0]!]));
		assert.deepStrictEqual(s.warnings, []);
	});

	test("no apron restrictions without a soft cap", async () => {
		g.setWithoutSavingToDB("salaryCapType", "none");
		const s = await trade.summary(makeTrade([pids[0]![0]!], [pids[1]![0]!]));
		assert.deepStrictEqual(s.warnings, []);
	});
});

describe("first apron trade rules", () => {
	let pids: number[][];

	beforeEach(async () => {
		// Team 0 is between the aprons after trading, because the second apron is moved out of the way
		pids = await setup([
			[50000, 40000, 40000],
			[60000, 30000, 25000],
		]);
		g.setWithoutSavingToDB("secondApronOverride", 500000);
	});

	test("cannot take back more than 110% of outgoing salary", async () => {
		const s = await trade.summary(makeTrade([pids[0]![0]!], [pids[1]![0]!]));
		assert.strictEqual(s.warnings.length, 1);
		assert(s.warnings[0]!.includes("first apron"));
	});

	test("can take back exactly 110% of outgoing salary", async () => {
		const s = await trade.summary(
			makeTrade([pids[0]![0]!], [pids[1]![1]!, pids[1]![2]!]),
		);
		assert.deepStrictEqual(s.warnings, []);
	});
});

describe("Stepien rule", () => {
	let dpids: Record<string, number>;

	beforeEach(async () => {
		await setup([[], [], []]);

		await idb.cache.draftPicks.addAll(
			[2016, 2017, 2018, 2019, 2020].flatMap((season) =>
				[0, 1, 2].map((tid) => ({
					tid,
					originalTid: tid,
					round: 1,
					pick: 0,
					season,
				})),
			),
		);

		dpids = {};
		for (const dp of await idb.cache.draftPicks.getAll()) {
			dpids[`${dp.originalTid}-${dp.season}`] = dp.dpid;
		}
	});

	test("cannot trade away firsts in consecutive seasons", async () => {
		const s = await trade.summary(
			makeTrade([], [], [dpids["0-2017"]!, dpids["0-2018"]!], []),
		);
		assert.strictEqual(s.warnings.length, 1);
		assert(s.warnings[0]!.includes("2017"));
		assert(s.warnings[0]!.includes("2018"));
	});

	test("can trade away firsts in non-consecutive seasons", async () => {
		const s = await trade.summary(
			makeTrade([], [], [dpids["0-2017"]!, dpids["0-2019"]!], []),
		);
		assert.deepStrictEqual(s.warnings, []);
	});

	test("receiving a first in return fixes it", async () => {
		const s = await trade.summary(
			makeTrade(
				[],
				[],
				[dpids["0-2017"]!, dpids["0-2018"]!],
				[dpids["1-2018"]!],
			),
		);
		assert.deepStrictEqual(s.warnings, []);
	});

	test("second round picks are not restricted", async () => {
		await idb.cache.draftPicks.addAll(
			[2017, 2018].map((season) => ({
				tid: 0,
				originalTid: 0,
				round: 2,
				pick: 0,
				season,
			})),
		);
		const secondRound = (await idb.cache.draftPicks.getAll())
			.filter((dp) => dp.round === 2)
			.map((dp) => dp.dpid);
		const s = await trade.summary(makeTrade([], [], secondRound, []));
		assert.deepStrictEqual(s.warnings, []);
	});

	test("not enforced when NBA-style rules are off", async () => {
		g.setWithoutSavingToDB("nbaStyleRules", false);
		const s = await trade.summary(
			makeTrade([], [], [dpids["0-2017"]!, dpids["0-2018"]!], []),
		);
		assert.deepStrictEqual(s.warnings, []);
	});
});
