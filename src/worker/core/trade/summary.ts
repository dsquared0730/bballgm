import { team } from "../index.ts";
import { idb } from "../../db/index.ts";
import { g, helpers } from "../../util/index.ts";
import type {
	DraftPick,
	Player,
	TradeSummary,
	TradeTeams,
} from "../../../common/types.ts";
import { orderBy } from "../../../common/utils.ts";
import {
	FIRST_APRON_TRADE_SALARY_MATCH,
	SECOND_APRON_TRADE_SALARY_MATCH,
	nbaRulesActive,
} from "../../../common/nbaRules.ts";
import getPayrollLines from "../finances/getPayrollLines.ts";
import isUntradable from "./isUntradable.ts";
import { getTradePlayers, isRightsOnly } from "./tradeOwner.ts";
import {
	describeSalaryRatio,
	getApronViolation,
	getStepienViolation,
} from "./nbaTradeRules.ts";

const getTeamOvr = async (playersRaw: Player[]) => {
	const players = await idb.getCopies.playersPlus(playersRaw, {
		attrs: ["injury", "pid", "value"],
		fuzz: true,
		ratings: ["ovr", "pos", "ovrs"],
		season: g.get("season"),
	});

	return team.ovr(players);
};

/**
 * Create a summary of the trade, for eventual display to the user.
 *
 * @memberOf core.trade
 * @param {Array.<Object>} teams Array of objects containing the assets for the two teams in the trade. The first object is for the user's team and the second is for the other team. Values in the objects are tid (team ID), pids (player IDs) and dpids (draft pick IDs).
 * @return {Promise.Object} Resolves to an object contianing the trade summary.
 */
const summary = async (teams: TradeTeams): Promise<TradeSummary> => {
	const tids = [teams[0].tid, teams[1].tid] as const;
	const pids = [teams[0].pids, teams[1].pids] as const;
	const dpids = [teams[0].dpids, teams[1].dpids] as const;
	const s: TradeSummary = {
		teams: [
			{
				name: "",
				ovrAfter: 0,
				ovrBefore: 0,
				payrollAfterTrade: 0,
				payrollBeforeTrade: 0,
				picks: [],
				total: 0,
				trade: [],
			},
			{
				name: "",
				ovrAfter: 0,
				ovrBefore: 0,
				payrollAfterTrade: 0,
				payrollBeforeTrade: 0,
				picks: [],
				total: 0,
				trade: [],
			},
		],
		warnings: [],
	};

	// Calculate properties of the trade
	const playersAfter: [Player[], Player[]] = [[], []];
	const ownedPicks: [DraftPick[], DraftPick[]] = [[], []];

	// Draft rights can be traded, but they aren't on the roster and have no salary until the player signs
	const rightsPids = new Set<number>();

	for (const i of [0, 1] as const) {
		const tradePlayers = await getTradePlayers(tids[i]);
		const playersBefore = tradePlayers.filter((p) => !isRightsOnly(p));
		for (const p of tradePlayers) {
			if (isRightsOnly(p)) {
				rightsPids.add(p.pid);
			}
		}
		const playersOrdered = orderBy(
			tradePlayers.filter(
				(p) => pids[i].includes(p.pid) && !isUntradable(p).untradable,
			),
			"valueFuzz",
			"desc",
		);
		const players = await idb.getCopies.playersPlus(playersOrdered, {
			attrs: ["pid", "name", "contract", "draft"],
			season: g.get("season"),
			tid: tids[i],
			showRookies: true,
			showNoStats: true,
		});
		s.teams[i].trade = players;
		s.teams[i].total = s.teams[i].trade.reduce(
			(memo, p) => memo + (rightsPids.has(p.pid) ? 0 : p.contract.amount),
			0,
		);

		const picks = await idb.cache.draftPicks.indexGetAll(
			"draftPicksByTid",
			tids[i],
		);
		ownedPicks[i] = picks;
		for (const dp of picks) {
			if (dpids[i].includes(dp.dpid)) {
				s.teams[i].picks.push({
					dpid: dp.dpid,
					desc: await helpers.pickDesc(dp, "short"),
					pick: dp.pick,
					round: dp.round,
					season: dp.season,
				});
			}
		}

		const j = i === 0 ? 1 : 0;
		s.teams[j].ovrBefore = await getTeamOvr(playersBefore);

		playersAfter[j].push(
			...playersBefore.filter(
				(p) => !(pids[i].includes(p.pid) && !isUntradable(p).untradable),
			),
		);
		playersAfter[i].push(
			...playersBefore.filter(
				(p) => pids[i].includes(p.pid) && !isUntradable(p).untradable,
			),
		);
	}
	for (const i of [0, 1] as const) {
		s.teams[i].ovrAfter = await getTeamOvr(playersAfter[i]);
	}

	const overCap: [boolean, boolean] = [false, false];
	const ratios: [number, number] = [0, 0];
	for (const j of [0, 1] as const) {
		const k = j === 0 ? 1 : 0;
		s.teams[j].name = `${g.get("teamInfoCache")[tids[j]]?.region} ${
			g.get("teamInfoCache")[tids[j]]?.name
		}`;

		if (s.teams[j].total > 0) {
			ratios[j] = Math.floor((100 * s.teams[k].total) / s.teams[j].total);
		} else if (s.teams[k].total > 0) {
			ratios[j] = Infinity;
		} else {
			ratios[j] = 100;
		}

		s.teams[j].payrollBeforeTrade = (await team.getPayroll(tids[j])) / 1000;
		s.teams[j].payrollAfterTrade =
			s.teams[j].payrollBeforeTrade + s.teams[k].total - s.teams[j].total;

		if (s.teams[j].payrollAfterTrade > g.get("salaryCap") / 1000) {
			overCap[j] = true;
		}
	}

	const softCapTradeSalaryMatch = g.get("softCapTradeSalaryMatch");

	const softCapCondition =
		g.get("salaryCapType") === "soft" &&
		((ratios[0] > softCapTradeSalaryMatch && overCap[0]) ||
			(ratios[1] > softCapTradeSalaryMatch && overCap[1]));

	const overCapAndIncreasing = (i: 0 | 1) =>
		overCap[i] && s.teams[i].payrollAfterTrade > s.teams[i].payrollBeforeTrade;

	const hardCapCondition =
		g.get("salaryCapType") === "hard" &&
		(overCapAndIncreasing(0) || overCapAndIncreasing(1));

	if (softCapCondition) {
		// Which team is at fault?;
		const j = ratios[0] > softCapTradeSalaryMatch ? 0 : 1;
		s.warnings.push(
			`The ${s.teams[j].name} are over the salary cap, so the players it receives must have a combined salary of less than ${softCapTradeSalaryMatch}% of the salaries of the players it trades away.  ${describeSalaryRatio(ratios[j])}`,
		);
		s.warningAmount = ratios[j];
	} else if (hardCapCondition) {
		const j = overCapAndIncreasing(0) ? 0 : 1;
		const amountIncrease =
			s.teams[j].payrollAfterTrade - s.teams[j].payrollBeforeTrade;
		const amountOverCap =
			s.teams[j].payrollAfterTrade - g.get("salaryCap") / 1000;
		s.warnings.push(
			`This trade is not allowed because it increases the payroll of the ${
				s.teams[j].name
			} by ${helpers.formatCurrency(
				amountIncrease,
				"M",
			)} and puts them over the salary cap by ${helpers.formatCurrency(
				amountOverCap,
				"M",
			)}.`,
		);
		s.warningAmount = amountOverCap;
	}

	if (
		nbaRulesActive({
			nbaStyleRules: g.get("nbaStyleRules"),
			salaryCapType: g.get("salaryCapType"),
		})
	) {
		const { firstApron, secondApron } = getPayrollLines();
		for (const j of [0, 1] as const) {
			const k = j === 0 ? 1 : 0;
			const violation = getApronViolation({
				payrollAfter: s.teams[j].payrollAfterTrade,
				incoming: s.teams[k].total,
				outgoingSalaries: s.teams[j].trade
					.filter((p) => !rightsPids.has(p.pid))
					.map((p) => p.contract.amount),
				firstApron: firstApron === undefined ? undefined : firstApron / 1000,
				secondApron: secondApron === undefined ? undefined : secondApron / 1000,
			});

			if (violation?.type === "secondApronMatch") {
				s.warnings.push(
					`The ${s.teams[j].name} would be over the second apron (${helpers.formatCurrency(
						(secondApron ?? 0) / 1000,
						"M",
					)}) after this trade, so the players it receives must have a combined salary of no more than ${SECOND_APRON_TRADE_SALARY_MATCH}% of the salaries of the players it trades away. ${describeSalaryRatio(violation.ratio)}`,
				);
				s.warningAmount ??= violation.ratio;
			} else if (violation?.type === "secondApronAggregation") {
				s.warnings.push(
					`The ${s.teams[j].name} would be over the second apron (${helpers.formatCurrency(
						(secondApron ?? 0) / 1000,
						"M",
					)}) after this trade, so it cannot combine the salaries of multiple players to take back more salary than its largest outgoing salary (${helpers.formatCurrency(
						violation.largest,
						"M",
					)}).`,
				);
				s.warningAmount ??= s.teams[k].total - violation.largest;
			} else if (violation?.type === "firstApronMatch") {
				s.warnings.push(
					`The ${s.teams[j].name} would be over the first apron (${helpers.formatCurrency(
						(firstApron ?? 0) / 1000,
						"M",
					)}) after this trade, so the players it receives must have a combined salary of no more than ${FIRST_APRON_TRADE_SALARY_MATCH}% of the salaries of the players it trades away. ${describeSalaryRatio(violation.ratio)}`,
				);
				s.warningAmount ??= violation.ratio;
			}
		}
	}

	if (g.get("nbaStyleRules")) {
		// Seasons for which first round picks have been generated, owned by anyone
		const allFirstRoundSeasons = new Set<number>();
		for (const dp of await idb.cache.draftPicks.getAll()) {
			if (dp.round === 1 && typeof dp.season === "number") {
				allFirstRoundSeasons.add(dp.season);
			}
		}

		for (const j of [0, 1] as const) {
			const k = j === 0 ? 1 : 0;
			const sent = new Set(dpids[j]);
			const received = new Set(dpids[k]);

			const ownedAfter = [
				...ownedPicks[j].filter((dp) => !sent.has(dp.dpid)),
				...ownedPicks[k].filter((dp) => received.has(dp.dpid)),
			];

			const firstRoundSeasons = (picks: DraftPick[]) => {
				const seasons: number[] = [];
				for (const dp of picks) {
					if (dp.round === 1 && typeof dp.season === "number") {
						seasons.push(dp.season);
					}
				}
				return seasons;
			};

			const violation = getStepienViolation({
				allFirstRoundSeasons,
				ownedFirstRoundSeasonsAfter: new Set(firstRoundSeasons(ownedAfter)),
				sentFirstRoundSeasons: firstRoundSeasons(
					ownedPicks[j].filter((dp) => sent.has(dp.dpid)),
				),
			});

			if (violation) {
				s.warnings.push(
					`This trade is not allowed because it would leave the ${s.teams[j].name} without a first round pick in either ${violation[0]} or ${violation[1]}. Teams must keep a first round pick in at least one of every two consecutive future drafts.`,
				);
			}
		}
	}

	return s;
};

export default summary;
