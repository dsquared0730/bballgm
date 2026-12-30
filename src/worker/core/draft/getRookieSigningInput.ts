import { idb } from "../../db/index.ts";
import { g } from "../../util/index.ts";
import { finances, team } from "../index.ts";
import { last } from "../../../common/utils.ts";
import type { Player } from "../../../common/types.ts";
import type { RookieSigningInput } from "./decideRookieSigning.ts";
import { isTwoWayActive } from "../twoWay/index.ts";

// Collect what the team's decision about signing a drafted player depends on
const getRookieSigningInput = async (
	tid: number,
	p: Pick<Player, "ratings" | "born" | "draft">,
	round: number,
): Promise<RookieSigningInput> => {
	// Contracts that end this season are about to expire, so they don't use up a spot for next season
	const allPlayers = (
		await idb.cache.players.indexGetAll("playersByTid", tid)
	).filter((p2) => p2.contract.exp > g.get("season"));
	const t = await idb.cache.teams.get(tid);

	// Two-way players aren't part of the standard roster
	const players = allPlayers.filter((p2) => !p2.contract.twoWay);

	const ovrs = players.map((p2) => last(p2.ratings).ovr).sort((a, b) => b - a);

	// End of the rotation: around the 10th best player, or the worst if the roster is short
	const benchOvr = ovrs[Math.min(9, ovrs.length - 1)] ?? 0;

	const pos = last(p.ratings).pos;
	const numAtPosition = players
		.map((p2) => ({ pos: last(p2.ratings).pos, ovr: last(p2.ratings).ovr }))
		.sort((a, b) => b.ovr - a.ovr)
		.slice(0, 10)
		.filter((p2) => p2.pos === pos).length;

	const payroll = await team.getPayroll(tid);
	const { luxuryPayroll } = finances.getPayrollLines();

	const { ovr, pot } = last(p.ratings);

	const twoWayOn = isTwoWayActive();
	const numTwoWay = allPlayers.length - players.length;

	return {
		round,
		ovr,
		pot,
		age: p.draft.year - p.born.year,
		rosterSize: players.length,
		maxRosterSize: g.get("maxRosterSize"),
		benchOvr,
		numAtPosition,
		strategy: t?.strategy ?? "contending",
		payrollOverLuxury: luxuryPayroll > 0 ? payroll / luxuryPayroll : 0,
		openTwoWaySpots: twoWayOn ? g.get("maxTwoWayPlayers") - numTwoWay : 0,
		twoWayEligible: twoWayOn,
	};
};

export default getRookieSigningInput;
