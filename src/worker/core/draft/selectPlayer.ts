import { PHASE } from "../../../common/constants.ts";
import { player, league, team } from "../index.ts";
import getRookieSalaries from "./getRookieSalaries.ts";
import { idb } from "../../db/index.ts";
import { g, helpers, local, logEvent } from "../../util/index.ts";
import type { DraftPick } from "../../../common/types.ts";
import getRookieContractLength from "./getRookieContractLength.ts";
import { last } from "../../../common/utils.ts";
import {
	isStillUnderIntlContract,
	rollIntlContract,
} from "../../../common/draftRights.ts";
import { randInt } from "../../../common/random.ts";
import { getNumPlayersTradedAwayNormalizedAll } from "../player/getNumPlayersTradedAwayNormalized.ts";
import { decideRookieSigning } from "./decideRookieSigning.ts";
import { giveDraftRights, isDraftRightsActive } from "./draftRights.ts";
import { getTwoWayContract } from "../twoWay/index.ts";
import getRookieSigningInput from "./getRookieSigningInput.ts";

/**
 * Select a player for the current drafting team.
 *
 * This can be called in response to the user clicking the "draft" button for a player, or by some other function like untilUserOrEnd.
 *
 * @memberOf core.draft
 * @param {object} dp Pick object, like from getOrder, that contains information like the team, round, etc.
 * @param {number} pid Integer player ID for the player to be drafted.
 * @return {Promise}
 */
const selectPlayer = async (
	dp: DraftPick,
	pid: number,
	{
		holdRights,
	}: {
		// Don't sign the player, just hold his draft rights. Only for the user's picks, AI teams decide on their own.
		holdRights?: boolean;
	} = {},
) => {
	if (dp.pick <= 0) {
		console.log(dp);
		throw new Error(`Invalid draft pick number "${dp.pick}"`);
	}

	const p = await idb.cache.players.get(pid);
	if (!p) {
		throw new Error("Invalid pid");
	}
	const prevTid = p.tid;
	p.tid = dp.tid;

	const expansionDraft = g.get("expansionDraft");

	const fantasyOrExpansionDraft =
		g.get("phase") === PHASE.FANTASY_DRAFT || expansionDraft.phase === "draft";

	if (fantasyOrExpansionDraft) {
		const fakeP = {
			...helpers.deepCopy(p),

			// These are only used for expansion draft UI, not fantasy draft
			prevTid,
			prevAbbrev: g.get("teamInfoCache")[prevTid]?.abbrev,
		};

		const { ovr, pot, skills } = last(p.ratings);

		fakeP.draft = {
			round: dp.round,
			pick: dp.pick,
			tid: dp.tid,
			year: g.get("season"),
			originalTid: dp.originalTid,
			pot,
			ovr,
			skills,
			dpid: dp.dpid,
		};
		local.fantasyDraftResults.push(fakeP);
	} else {
		p.draft = {
			round: dp.round,
			pick: dp.pick,
			tid: dp.tid,
			year: g.get("season"),
			originalTid: dp.originalTid,
			pot: p.ratings[0].pot,
			ovr: p.ratings[0].ovr,
			skills: p.ratings[0].skills,
			dpid: dp.dpid,
		};
	}

	// With draft rights, a team may hold a drafted player's rights instead of signing him, or let him go to free agency
	let rightsDecision: "sign" | "twoWay" | "rights" | "release" = "sign";
	if (
		!fantasyOrExpansionDraft &&
		g.get("draftPickAutoContract") &&
		isDraftRightsActive()
	) {
		const userTeam = g.get("userTids").includes(dp.tid) && !g.get("spectator");

		// Players who are not already known to be under a foreign contract might be
		if (p.intlContract === undefined) {
			const intlContract = rollIntlContract({
				country: helpers.getCountry(p.born.loc),
				overallPick: dp.pick + (dp.round - 1) * g.get("numActiveTeams"),
				season: g.get("season"),
				random: Math.random,
				randomYears: randInt,
			});
			if (intlContract) {
				p.intlContract = intlContract;
			}
		}

		if (
			isStillUnderIntlContract(
				p,
				g.get("season"),
				g.get("phase") > PHASE.PLAYOFFS,
			)
		) {
			// Still playing for a team abroad, so can't sign yet
			rightsDecision = "rights";
		} else if (userTeam) {
			rightsDecision = holdRights ? "rights" : "sign";
		} else {
			rightsDecision = decideRookieSigning(
				await getRookieSigningInput(dp.tid, p, dp.round),
			);
		}
	}

	// Contract
	if (!fantasyOrExpansionDraft) {
		if (rightsDecision === "rights") {
			giveDraftRights(p, dp.tid, { round: dp.round, pick: dp.pick });
		} else if (rightsDecision === "release") {
			player.addToFreeAgents(p, await getNumPlayersTradedAwayNormalizedAll());
		} else if (rightsDecision === "twoWay") {
			// Two years, the longest a two-way contract can be
			player.setContract(p, getTwoWayContract(2), true);
		} else if (!g.get("draftPickAutoContract")) {
			// Make it an expiring contract, so player immediately becomes a free agent
			player.setContract(
				p,
				{
					amount: g.get("minContract"),
					exp: g.get("season"),
				},
				true,
			);
		} else {
			const rookieSalaries = getRookieSalaries();
			const i = dp.pick - 1 + g.get("numActiveTeams") * (dp.round - 1);

			let exp = g.get("season");
			if (g.get("salaryCapType") !== "hard") {
				// Auto sign in soft/no cap. Otherwise (hard) leave exp set to current season so player will have to manually sign contract, in case it would go over the cap
				exp += getRookieContractLength(dp.round);
			}

			player.setContract(
				p,
				{
					amount: rookieSalaries[i]!,
					exp,
					rookie: true,
				},
				true,
			);
		}
	}

	// Add stats row if necessary (fantasy draft in ongoing season)
	const nextPhase = g.get("nextPhase");
	if (
		g.get("phase") === PHASE.FANTASY_DRAFT &&
		nextPhase !== undefined &&
		nextPhase <= PHASE.PLAYOFFS
	) {
		player.setJerseyNumber(p, await player.genJerseyNumber(p));
	}

	const pickNum =
		dp.pick +
		(dp.round - 1) *
			(g.get("phase") === PHASE.EXPANSION_DRAFT &&
			expansionDraft.phase === "draft"
				? expansionDraft.expansionTids.length
				: g.get("numActiveTeams"));
	const draftName =
		g.get("phase") === PHASE.FANTASY_DRAFT
			? `${g.get("season")} fantasy draft`
			: g.get("phase") === PHASE.EXPANSION_DRAFT
				? `${g.get("season")} expansion draft`
				: `<a href="${helpers.leagueUrl([
						"draft_history",
						g.get("season"),
					])}">${g.get("season")} draft</a>`;

	if (!p.transactions) {
		p.transactions = [];
	}
	p.transactions.push({
		season: g.get("season"),
		phase: g.get("phase"),
		tid: dp.tid,
		type: "draft",
		pickNum,
	});

	await idb.cache.players.put(p);
	await idb.cache.draftPicks.delete(dp.dpid);

	let score = 0;
	if (pickNum === 1) {
		score = 20;
	} else if (pickNum <= 5) {
		score = 10;
	}

	const eventTids = [dp.tid];

	if (
		g.get("phase") === PHASE.EXPANSION_DRAFT &&
		expansionDraft.phase === "draft"
	) {
		const numDraftedByThisTeam =
			expansionDraft.numPerTeamDrafted?.[prevTid] !== undefined
				? expansionDraft.numPerTeamDrafted[prevTid] + 1
				: 1;

		await league.setGameAttributes({
			expansionDraft: {
				...expansionDraft,
				numPerTeamDrafted: {
					...expansionDraft.numPerTeamDrafted,
					[prevTid]: numDraftedByThisTeam,
				},
				availablePids: expansionDraft.availablePids.filter(
					(pid2) => pid !== pid2,
				),
			},
		});

		eventTids.push(prevTid);
	}

	logEvent({
		type: "draft",
		text: `The <a href="${helpers.leagueUrl([
			"roster",
			`${g.get("teamInfoCache")[dp.tid]?.abbrev}_${dp.tid}`,
			g.get("season"),
		])}">${
			g.get("teamInfoCache")[dp.tid]?.name
		}</a> selected <a href="${helpers.leagueUrl(["player", p.pid])}">${
			p.firstName
		} ${p.lastName}</a> with the ${helpers.ordinal(
			pickNum,
		)} pick in the ${draftName}${
			rightsDecision === "twoWay"
				? ", and signed him to a two-way contract"
				: rightsDecision === "rights"
					? ", and hold his draft rights"
					: rightsDecision === "release"
						? ", but did not sign him"
						: ""
		}.`,
		showNotification: false,
		pids: [p.pid],
		tids: eventTids,
		score,
	});

	if (
		(rightsDecision === "sign" || rightsDecision === "twoWay") &&
		g.get("userTids").includes(dp.tid) &&
		!g.get("spectator")
	) {
		const t = await idb.cache.teams.get(dp.tid);
		const onlyNewPlayers = t ? !t.keepRosterSorted : false;
		await team.rosterAutoSort(dp.tid, onlyNewPlayers);
	}
};

export default selectPlayer;
