import { PHASE, PLAYER } from "../../../common/constants.ts";
import {
	draftRightsActive,
	getRightsLapseSeason,
	isStillUnderIntlContract,
} from "../../../common/draftRights.ts";
import type { Player, PlayerContract } from "../../../common/types.ts";
import { getTwoWayContract, getTwoWayError } from "../twoWay/index.ts";
import { idb } from "../../db/index.ts";
import { g, helpers, logEvent } from "../../util/index.ts";
import { player, team } from "../index.ts";
import { getNumPlayersTradedAwayNormalizedAll } from "../player/getNumPlayersTradedAwayNormalized.ts";
import { decideRookieSigning } from "./decideRookieSigning.ts";
import getRookieContract from "./getRookieContract.ts";
import getRookieSigningInput from "./getRookieSigningInput.ts";

const playerLink = (p: Pick<Player, "pid" | "firstName" | "lastName">) =>
	`<a href="${helpers.leagueUrl(["player", p.pid])}">${p.firstName} ${p.lastName}</a>`;

const teamLink = (tid: number) =>
	`<a href="${helpers.leagueUrl([
		"roster",
		`${g.get("teamInfoCache")[tid]?.abbrev}_${tid}`,
		g.get("season"),
	])}">${g.get("teamInfoCache")[tid]?.name}</a>`;

export const isDraftRightsActive = () => {
	return draftRightsActive({
		nbaStyleRules: g.get("nbaStyleRules"),
		salaryCapType: g.get("salaryCapType"),
	});
};

export const getDraftRightsPlayers = async (tid?: number) => {
	const players = await idb.cache.players.indexGetAll(
		"playersByTid",
		PLAYER.DRAFT_RIGHTS,
	);
	return tid === undefined
		? players
		: players.filter((p) => p.rights?.tid === tid);
};

// Give a team the rights to a drafted player without signing him. The contract he would sign is stored so he has a value in trades, but it doesn't count toward payroll until he actually signs.
export const giveDraftRights = (
	p: Player,
	tid: number,
	draft: { round: number; pick: number },
) => {
	p.tid = PLAYER.DRAFT_RIGHTS;
	p.rights = {
		tid,
		year: g.get("season"),
	};
	player.setContract(p, getRookieContract(draft), false);
};

export const signDraftRights = async (
	p: Player,
	{ twoWay }: { twoWay?: boolean } = {},
) => {
	if (p.tid !== PLAYER.DRAFT_RIGHTS || !p.rights) {
		throw new Error("Player's rights are not held by a team");
	}

	const tid = p.rights.tid;
	const phase = g.get("phase");

	let contract: PlayerContract;
	if (twoWay) {
		const error = await getTwoWayError(p, tid, 2);
		if (error) {
			throw new Error(error);
		}
		contract = getTwoWayContract(2, phase);
	} else {
		contract = getRookieContract(p.draft, phase);
	}
	delete p.rights;

	await player.sign(p, tid, contract, phase);
	await idb.cache.players.put(p);

	const t = await idb.cache.teams.get(tid);
	if (g.get("userTids").includes(tid) && !g.get("spectator")) {
		await team.rosterAutoSort(tid, t ? !t.keepRosterSorted : false);
	}
};

const releaseToFreeAgency = async (p: Player) => {
	delete p.rights;
	player.addToFreeAgents(p, await getNumPlayersTradedAwayNormalizedAll());
	await idb.cache.players.put(p);
};

export const renounceDraftRights = async (p: Player) => {
	if (p.tid !== PLAYER.DRAFT_RIGHTS || !p.rights) {
		throw new Error("Player's rights are not held by a team");
	}

	const tid = p.rights.tid;
	await releaseToFreeAgency(p);
	await idb.cache.players.put(p);

	await logEvent({
		type: "draft",
		text: `The ${teamLink(tid)} renounced their draft rights to ${playerLink(p)}.`,
		showNotification: false,
		pids: [p.pid],
		tids: [tid],
		score: 0,
	});
};

/**
 * Teams lose draft rights that have run out: one year after the draft, or one year after a foreign contract ends. Meant to be called at the start of the draft lottery phase, when a season is over.
 */
export const lapseDraftRights = async () => {
	const season = g.get("season");
	for (const p of await getDraftRightsPlayers()) {
		if (!p.rights || season < getRightsLapseSeason(p)) {
			continue;
		}

		const tid = p.rights.tid;
		await releaseToFreeAgency(p);

		if (g.get("userTids").includes(tid)) {
			await logEvent({
				type: "draft",
				text: `The ${teamLink(tid)} lost their draft rights to ${playerLink(p)} because they were not signed in time.`,
				showNotification: false,
				pids: [p.pid],
				tids: [tid],
				score: 0,
			});
		}
	}
};

/**
 * AI teams decide whether to sign players whose rights they hold, once they are free to sign: not under a foreign contract anymore. The user's team is never signed automatically.
 */
export const autoSignDraftRights = async () => {
	const season = g.get("season");
	const afterPlayoffs = g.get("phase") > PHASE.PLAYOFFS;

	for (const p of await getDraftRightsPlayers()) {
		if (!p.rights) {
			continue;
		}

		const tid = p.rights.tid;
		if (g.get("userTids").includes(tid) && !g.get("spectator")) {
			continue;
		}

		if (isStillUnderIntlContract(p, season, afterPlayoffs)) {
			continue;
		}

		const input = await getRookieSigningInput(tid, p, p.draft.round);
		if (decideRookieSigning(input) === "sign") {
			await signDraftRights(p);
		}
	}
};
