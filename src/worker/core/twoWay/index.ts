import { PHASE } from "../../../common/constants.ts";
import {
	getTwoWaySalary,
	getYearsOfService,
	isEligibleForTwoWay,
	twoWayActive,
} from "../../../common/twoWay.ts";
import type { Player } from "../../../common/types.ts";
import { idb } from "../../db/index.ts";
import { g } from "../../util/index.ts";
import { last, orderBy } from "../../../common/utils.ts";
import { finances, player } from "../index.ts";
import { decideUdfaSigning } from "../freeAgents/udfaScoring.ts";

export const isTwoWayActive = () => {
	return twoWayActive({
		maxTwoWayPlayers: g.get("maxTwoWayPlayers"),
		nbaStyleRules: g.get("nbaStyleRules"),
		salaryCapType: g.get("salaryCapType"),
	});
};

// In the offseason, the season number hasn't gone up yet, but a new contract starts next season
const getFirstSeason = (phase = g.get("phase")) => {
	return phase > PHASE.PLAYOFFS ? g.get("season") + 1 : g.get("season");
};

export const getTwoWayContract = (length: number, phase = g.get("phase")) => {
	return {
		amount: getTwoWaySalary(g.get("minContract")),
		exp: getFirstSeason(phase) + length - 1,
		twoWay: true as const,
	};
};

export const getPlayerYearsOfServiceBefore = (
	p: Pick<Player, "stats">,
	phase = g.get("phase"),
) => {
	const firstSeason = getFirstSeason(phase);
	return getYearsOfService(
		p.stats
			.filter((row) => row.season < firstSeason)
			.map((row) => ({
				season: row.season,
				gp: row.gp ?? 0,
				playoffs: row.playoffs,
				tid: row.tid,
			})),
	);
};

export const getTwoWayPlayers = async (tid: number) => {
	const players = await idb.cache.players.indexGetAll("playersByTid", tid);
	return players.filter((p) => p.contract.twoWay);
};

export const getStandardPlayers = async (tid: number) => {
	const players = await idb.cache.players.indexGetAll("playersByTid", tid);
	return isTwoWayActive() ? players.filter((p) => !p.contract.twoWay) : players;
};

// Returns an error message if this player can't sign a two-way contract with this team
export const getTwoWayError = async (
	p: Pick<Player, "stats">,
	tid: number,
	length: number,
) => {
	if (!isTwoWayActive()) {
		return "Two-way contracts are not enabled in this league.";
	}

	if (
		!isEligibleForTwoWay({
			yearsOfServiceBefore: getPlayerYearsOfServiceBefore(p),
			contractLength: length,
		})
	) {
		return "Only players in their fourth NBA season or earlier can sign two-way contracts, and the contract can't run past that.";
	}

	if ((await getTwoWayPlayers(tid)).length >= g.get("maxTwoWayPlayers")) {
		return `Your team already has the maximum number of two-way players (${g.get("maxTwoWayPlayers")}).`;
	}

	return undefined;
};

export const signTwoWay = async (p: Player, tid: number, length: number) => {
	const error = await getTwoWayError(p, tid, length);
	if (error) {
		throw new Error(error);
	}

	delete p.rights;
	await player.sign(p, tid, getTwoWayContract(length), g.get("phase"));
	await idb.cache.players.put(p);
};

export const convertTwoWayToStandard = async (p: Player) => {
	if (!p.contract.twoWay || p.tid < 0) {
		throw new Error("Not a two-way player");
	}

	const numStandard = (await getStandardPlayers(p.tid)).length;
	if (numStandard >= g.get("maxRosterSize")) {
		throw new Error(
			`Your standard roster is full (${g.get("maxRosterSize")} players). Release someone first.`,
		);
	}

	// Standard contract at the minimum for two seasons. Replaces the two-way salaries.
	const firstSeason = getFirstSeason();
	p.salaries = p.salaries.filter((row) => row.season < firstSeason);
	player.setContract(
		p,
		{
			amount: g.get("minContract"),
			exp: firstSeason + 1,
		},
		true,
	);
	await idb.cache.players.put(p);
};

/**
 * AI teams convert a two-way player who has earned it to a standard contract, if there is room.
 */
export const autoConvertTwoWay = async () => {
	if (!isTwoWayActive()) {
		return;
	}

	for (const t of await idb.cache.teams.getAll()) {
		if (
			t.disabled ||
			(g.get("userTids").includes(t.tid) && !g.get("spectator"))
		) {
			continue;
		}

		const standard = await getStandardPlayers(t.tid);
		if (standard.length >= g.get("maxRosterSize")) {
			continue;
		}

		const ovrs = standard.map((p) => last(p.ratings).ovr).sort((a, b) => b - a);
		const benchOvr = ovrs[Math.min(9, ovrs.length - 1)] ?? 0;

		const best = orderBy(await getTwoWayPlayers(t.tid), "value", "desc")[0];
		if (best && last(best.ratings).ovr >= benchOvr - 1 && Math.random() < 0.7) {
			await convertTwoWayToStandard(best);
		}
	}
};

/**
 * An AI team with an open two-way slot looks for a free agent who fits, like a young player with upside.
 */
export const autoSignTwoWayFreeAgent = async (
	tid: number,
	freeAgents: Player[],
	payroll: number,
	strategy: "contending" | "rebuilding",
) => {
	if (!isTwoWayActive()) {
		return undefined;
	}

	const twoWayPlayers = await getTwoWayPlayers(tid);
	const openTwoWaySpots = g.get("maxTwoWayPlayers") - twoWayPlayers.length;
	if (openTwoWaySpots <= 0) {
		return undefined;
	}

	const standard = await getStandardPlayers(tid);
	const ovrs = standard.map((p) => last(p.ratings).ovr).sort((a, b) => b - a);
	const benchOvr = ovrs[Math.min(9, ovrs.length - 1)] ?? 0;
	const topPositions = standard
		.map((p) => ({ pos: last(p.ratings).pos, ovr: last(p.ratings).ovr }))
		.sort((a, b) => b.ovr - a.ovr)
		.slice(0, 10);
	const { luxuryPayroll } = finances.getPayrollLines();

	for (const p of freeAgents.slice(0, 20)) {
		const ratings = last(p.ratings);
		const eligible = isEligibleForTwoWay({
			yearsOfServiceBefore: getPlayerYearsOfServiceBefore(p),
			contractLength: 1,
		});
		if (!eligible) {
			continue;
		}

		const decision = decideUdfaSigning({
			ovr: ratings.ovr,
			pot: ratings.pot,
			age: g.get("season") - p.born.year,
			twoWayEligible: true,
			openStandardSpots: 0,
			openTwoWaySpots,
			benchOvr,
			numAtPosition: topPositions.filter((row) => row.pos === ratings.pos)
				.length,
			strategy,
			payrollOverLuxury: luxuryPayroll > 0 ? payroll / luxuryPayroll : 0,
		});
		if (decision === "twoWay") {
			await signTwoWay(p, tid, 1);
			return p;
		}
	}

	return undefined;
};

// Players who take up a spot on the standard roster
export const countStandard = (players: Pick<Player, "contract">[]) => {
	if (!isTwoWayActive()) {
		return players.length;
	}
	return players.filter((p) => !p.contract.twoWay).length;
};
