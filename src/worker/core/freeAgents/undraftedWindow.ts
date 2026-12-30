import { PLAYER } from "../../../common/constants.ts";
import { last } from "../../../common/utils.ts";
import { shuffle } from "../../../common/random.ts";
import type { Player } from "../../../common/types.ts";
import { idb } from "../../db/index.ts";
import { g, local } from "../../util/index.ts";
import { finances, player, team } from "../index.ts";
import { isDraftRightsActive } from "../draft/draftRights.ts";
import { getNumPlayersTradedAwayNormalizedAll } from "../player/getNumPlayersTradedAwayNormalized.ts";
import {
	getPlayerYearsOfServiceBefore,
	getTwoWayContract,
	isTwoWayActive,
} from "../twoWay/index.ts";
import { isEligibleForTwoWay } from "../../../common/twoWay.ts";
import { decideUdfaSigning, type UdfaDecision } from "./udfaScoring.ts";

const getUndraftedFreeAgents = async () => {
	return (
		await idb.cache.players.indexGetAll("playersByTid", PLAYER.FREE_AGENT)
	).filter((p) => p.draft.year === g.get("season") && p.draft.round === 0);
};

/**
 * Right after the draft, players nobody picked become free agents, so they can be signed before the rest of free agency starts. Real teams sign a lot of them to two-way or minimum contracts.
 */
export const startUndraftedWindow = async () => {
	if (!isDraftRightsActive()) {
		return;
	}

	const undrafted = (
		await idb.cache.players.indexGetAll("playersByTid", PLAYER.UNDRAFTED)
	).filter((p) => p.draft.year === g.get("season"));

	const numPlayersTradedAwayNormalized =
		await getNumPlayersTradedAwayNormalizedAll();
	for (const p of undrafted) {
		player.addToFreeAgents(p, numPlayersTradedAwayNormalized);

		// They sign for the minimum
		p.contract = {
			amount: g.get("minContract"),
			exp: g.get("season") + 2,
		};
	}
	await idb.cache.players.putAll(undrafted);
};

const MAX_ROUNDS = 8;

/**
 * AI teams sign undrafted players. Each team looks at the best fit among the remaining players, and may sign him to a two-way or minimum contract depending on roster room, need, how good he is, and how much upside he has. There's no limit on how many a team can sign other than the roster and two-way slots.
 */
export const runUndraftedWindow = async () => {
	if (!isDraftRightsActive()) {
		return;
	}

	let candidates = await getUndraftedFreeAgents();
	if (candidates.length === 0) {
		return;
	}

	const twoWayOn = isTwoWayActive();
	const teams = (await idb.cache.teams.getAll()).filter((t) => {
		if (t.disabled) {
			return false;
		}
		return !(
			g.get("userTids").includes(t.tid) &&
			!local.autoPlayUntil &&
			!g.get("spectator")
		);
	});

	const { luxuryPayroll } = finances.getPayrollLines();
	const maxRosterSize = g.get("maxRosterSize");
	const maxTwoWay = twoWayOn ? g.get("maxTwoWayPlayers") : 0;
	const contractLength = 1;

	type TeamState = {
		tid: number;
		strategy: "contending" | "rebuilding";
		standard: Player[];
		twoWay: Player[];
		payroll: number;
	};

	const states: TeamState[] = [];
	for (const t of teams) {
		// Contracts that end this season are about to expire, so they don't use up a spot for next season
		const all = (
			await idb.cache.players.indexGetAll("playersByTid", t.tid)
		).filter((p) => p.contract.exp > g.get("season"));
		states.push({
			tid: t.tid,
			strategy: t.strategy,
			standard: twoWayOn ? all.filter((p) => !p.contract.twoWay) : all,
			twoWay: twoWayOn ? all.filter((p) => p.contract.twoWay) : [],
			payroll: await team.getPayroll(t.tid),
		});
	}

	const eligible = new Map<number, boolean>();
	for (const p of candidates) {
		eligible.set(
			p.pid,
			twoWayOn &&
				isEligibleForTwoWay({
					yearsOfServiceBefore: getPlayerYearsOfServiceBefore(p),
					contractLength,
				}),
		);
	}

	for (let round = 0; round < MAX_ROUNDS && candidates.length > 0; round++) {
		let signedThisRound = 0;
		shuffle(states);

		for (const state of states) {
			const ovrs = state.standard
				.map((p) => last(p.ratings).ovr)
				.sort((a, b) => b - a);
			const benchOvr = ovrs[Math.min(9, ovrs.length - 1)] ?? 0;
			const openStandardSpots = maxRosterSize - state.standard.length;
			const openTwoWaySpots = maxTwoWay - state.twoWay.length;
			if (openStandardSpots <= 0 && openTwoWaySpots <= 0) {
				continue;
			}

			const topPositions = state.standard
				.map((p) => ({ pos: last(p.ratings).pos, ovr: last(p.ratings).ovr }))
				.sort((a, b) => b.ovr - a.ovr)
				.slice(0, 10);

			// Best few players by value first, so a team's pick is usually one of the best ones left
			let chosen:
				| { p: Player; decision: NonNullable<UdfaDecision> }
				| undefined;
			for (const p of candidates.slice(0, 15)) {
				const ratings = last(p.ratings);
				const decision = decideUdfaSigning({
					ovr: ratings.ovr,
					pot: ratings.pot,
					age: g.get("season") - p.born.year,
					twoWayEligible: eligible.get(p.pid) ?? false,
					openStandardSpots,
					openTwoWaySpots,
					benchOvr,
					numAtPosition: topPositions.filter((row) => row.pos === ratings.pos)
						.length,
					strategy: state.strategy,
					payrollOverLuxury:
						luxuryPayroll > 0 ? state.payroll / luxuryPayroll : 0,
				});
				if (decision) {
					chosen = { p, decision };
					break;
				}
			}

			if (!chosen) {
				continue;
			}

			const { p, decision } = chosen;
			candidates = candidates.filter((p2) => p2.pid !== p.pid);

			const contract =
				decision === "twoWay"
					? getTwoWayContract(contractLength)
					: {
							amount: g.get("minContract"),
							exp: g.get("season") + contractLength,
						};
			await player.sign(p, state.tid, contract, g.get("phase"));
			await idb.cache.players.put(p);
			signedThisRound += 1;

			if (decision === "twoWay") {
				state.twoWay.push(p);
			} else {
				state.standard.push(p);
				state.payroll += contract.amount;
			}
		}

		if (signedThisRound === 0) {
			break;
		}
	}
};
