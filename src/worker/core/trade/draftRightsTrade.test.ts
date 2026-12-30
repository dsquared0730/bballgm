import { assert, beforeEach, describe, test } from "vitest";
import { PHASE, PLAYER } from "../../../common/constants.ts";
import { DEFAULT_LEVEL } from "../../../common/budgetLevels.ts";
import type { Player, TradeTeams } from "../../../common/types.ts";
import { mockIDBLeague, resetCache, resetG } from "../../../test/helpers.ts";
import { idb } from "../../db/index.ts";
import { g, helpers } from "../../util/index.ts";
import { player, team, trade } from "../index.ts";
import processTrade from "./processTrade.ts";
import { getTradeOwner, getTradePlayers } from "./tradeOwner.ts";
import updatePlayers from "./updatePlayers.ts";

const NUM_TEAMS = 3;

const makeTrade = (pids0: number[], pids1: number[]): TradeTeams => [
	{ tid: 0, pids: pids0, pidsExcluded: [], dpids: [], dpidsExcluded: [] },
	{ tid: 1, pids: pids1, pidsExcluded: [], dpids: [], dpidsExcluded: [] },
];

let rights: Player;
let rosterPlayer: Player;

beforeEach(async () => {
	resetG();
	idb.league = mockIDBLeague();
	g.setWithoutSavingToDB("numTeams", NUM_TEAMS);
	g.setWithoutSavingToDB("numActiveTeams", NUM_TEAMS);
	g.setWithoutSavingToDB("phase", PHASE.DRAFT);
	g.setWithoutSavingToDB("salaryCapType", "soft");
	g.setWithoutSavingToDB("nbaStyleRules", true);

	// Team 0 holds the rights to an unsigned first round pick, and each of teams 0 and 1 has one rostered player
	const draftee = player.generate(
		PLAYER.DRAFT_RIGHTS,
		19,
		2016,
		false,
		DEFAULT_LEVEL,
	);
	draftee.contract = { amount: 5000, exp: 2018, rookie: true };
	draftee.draft.round = 1;
	draftee.draft.pick = 4;
	draftee.rights = { tid: 0, year: 2016 };

	const p0 = player.generate(0, 28, 2010, false, DEFAULT_LEVEL);
	p0.contract = { amount: 10000, exp: 2018 };
	const p1 = player.generate(1, 28, 2010, false, DEFAULT_LEVEL);
	p1.contract = { amount: 10000, exp: 2018 };

	const teamsDefault = helpers.getTeamsDefault().slice(0, NUM_TEAMS);
	await resetCache({
		players: [draftee, p0, p1],
		teams: teamsDefault.map(team.generate),
	});

	const all = await idb.cache.players.getAll();
	rights = all.find((p) => p.tid === PLAYER.DRAFT_RIGHTS)!;
	rosterPlayer = all.find((p) => p.tid === 0)!;
});

describe("trading draft rights", () => {
	test("rights show up for the team that holds them, as a trade asset but not on the roster", async () => {
		assert.deepStrictEqual(
			(await getTradePlayers(0)).map((p) => p.pid).sort(),
			[rights.pid, rosterPlayer.pid].sort(),
		);
		assert.deepStrictEqual(
			(await getTradePlayers(1)).map((p) => p.tid),
			[1],
		);
		assert.strictEqual(getTradeOwner(rights), 0);
	});

	test("only the team holding the rights can trade them", async () => {
		const teams = await updatePlayers(makeTrade([], [rights.pid]));
		assert.deepStrictEqual(teams[1].pids, []);

		const teams2 = await updatePlayers(makeTrade([rights.pid], []));
		assert.deepStrictEqual(teams2[0].pids, [rights.pid]);
	});

	test("rights have no salary in the trade summary", async () => {
		const s = await trade.summary(makeTrade([rights.pid], []));
		assert.strictEqual(s.teams[0].trade.length, 1);
		assert.strictEqual(s.teams[0].total, 0);
		assert.strictEqual(s.teams[1].total, 0);
		assert.strictEqual(
			s.teams[0].payrollBeforeTrade,
			s.teams[0].payrollAfterTrade,
		);
		assert.strictEqual(
			s.teams[1].payrollBeforeTrade,
			s.teams[1].payrollAfterTrade,
		);
		assert.deepStrictEqual(s.warnings, []);
	});

	test("trading for rights does not use up cap room like a salary does", async () => {
		// Team 1 is over the cap, which would normally stop it from taking any salary without sending some out
		g.setWithoutSavingToDB("salaryCap", 5000);
		const s = await trade.summary(makeTrade([rights.pid], []));
		assert.deepStrictEqual(s.warnings, []);
	});

	test("processing the trade moves the rights, not the player's team", async () => {
		await processTrade(makeTrade([rights.pid], []), undefined);

		const p = await idb.cache.players.get(rights.pid);
		assert(p);
		assert.strictEqual(p.tid, PLAYER.DRAFT_RIGHTS);
		assert.strictEqual(p.rights?.tid, 1);

		// And the new team's cap hold now includes him
		assert.strictEqual(await team.getCapHold(0), 0);
		assert.strictEqual(await team.getCapHold(1), 5000);
	});

	test("undoing the trade gives the rights back", async () => {
		const undo = await processTrade(makeTrade([rights.pid], []), undefined);
		assert.strictEqual(
			(await idb.cache.players.get(rights.pid))?.rights?.tid,
			1,
		);

		assert.strictEqual(await undo(), true);
		const p = await idb.cache.players.get(rights.pid);
		assert.strictEqual(p?.tid, PLAYER.DRAFT_RIGHTS);
		assert.strictEqual(p?.rights?.tid, 0);
	});
});
