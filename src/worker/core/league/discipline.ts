import { idb } from "../../db/index.ts";
import { g, helpers, logEvent } from "../../util/index.ts";
import type { ForfeitedDraftPick } from "../../../common/types.ts";
import setGameAttributes from "./setGameAttributes.ts";

// League discipline actions. Each one applies its effect and records a "discipline" event, which is the only record of it kept besides the effect itself. Suspensions are not implemented yet.

// Event text is rendered as HTML, so escape anything typed by the user
const escapeHtml = (text: string) =>
	text
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;");

const teamLink = (tid: number) =>
	`<a href="${helpers.leagueUrl([
		"roster",
		`${g.get("teamInfoCache")[tid]?.abbrev}_${tid}`,
		g.get("season"),
	])}">${g.get("teamInfoCache")[tid]?.name}</a>`;

const describePicks = (picks: ForfeitedDraftPick[]) => {
	const bySeason = (a: ForfeitedDraftPick, b: ForfeitedDraftPick) =>
		a.season - b.season;
	const groups = Map.groupBy(picks, (dp) => dp.round);
	const parts = [];
	for (const [round, roundPicks] of groups) {
		const seasons = roundPicks.toSorted(bySeason).map((dp) => dp.season);
		const first = seasons[0];
		const last = seasons.at(-1);
		const label = `${helpers.ordinal(round)} round`;
		parts.push(
			seasons.length === 1 || first === last
				? `${first} ${label} pick`
				: `${first} to ${last} ${label} picks`,
		);
	}
	return parts.join(" and ");
};

/**
 * Take draft picks away from a team. They are stored as a list of {originalTid, season, round, reason} that genPicks applies whenever it creates a pick, so picks for seasons that don't exist yet are forfeited too once they are generated.
 *
 * Picks are identified by original team, so a forfeited pick is removed even if it was already traded to another team.
 */
export const forfeitDraftPicks = async (
	picks: Omit<ForfeitedDraftPick, "reason">[],
	reason: string,
) => {
	if (picks.length === 0) {
		throw new Error("No draft picks specified");
	}

	const teamInfoCache = g.get("teamInfoCache");
	for (const pick of picks) {
		const t = teamInfoCache[pick.originalTid];
		if (!t || t.disabled) {
			throw new Error(`Invalid team ID ${pick.originalTid}`);
		}
		if (!Number.isInteger(pick.season) || pick.season < g.get("season")) {
			throw new Error(`Invalid season ${pick.season}`);
		}
		if (
			!Number.isInteger(pick.round) ||
			pick.round < 1 ||
			pick.round > g.get("numDraftRounds")
		) {
			throw new Error(`Invalid round ${pick.round}`);
		}
	}

	const existing = g.get("forfeitedDraftPicks");
	const newPicks: ForfeitedDraftPick[] = [];
	for (const pick of picks) {
		const alreadyForfeited = [...existing, ...newPicks].some(
			(dp) =>
				dp.originalTid === pick.originalTid &&
				dp.season === pick.season &&
				dp.round === pick.round,
		);
		if (!alreadyForfeited) {
			newPicks.push({ ...pick, reason });
		}
	}

	if (newPicks.length === 0) {
		return;
	}

	// This also runs genPicks, which deletes any of these picks that already exist
	await setGameAttributes({
		forfeitedDraftPicks: [...existing, ...newPicks],
	});

	const tids = [...new Set(newPicks.map((dp) => dp.originalTid))];
	for (const tid of tids) {
		const teamPicks = newPicks.filter((dp) => dp.originalTid === tid);
		await logEvent({
			type: "discipline",
			text: `The ${teamLink(tid)} forfeited their ${describePicks(teamPicks)} as a penalty: ${escapeHtml(reason)}`,
			tids: [tid],
			showNotification: g.get("userTids").includes(tid),
			score: 20,
		});
	}
};

/**
 * Fine a team. The amount is in thousands of dollars and comes out of the team's cash.
 */
export const fineTeam = async ({
	tid,
	amount,
	reason,
}: {
	tid: number;
	amount: number;
	reason: string;
}) => {
	if (!(amount > 0)) {
		throw new Error("Fine must be greater than 0");
	}

	const teamSeason = await idb.cache.teamSeasons.indexGet(
		"teamSeasonsByTidSeason",
		[tid, g.get("season")],
	);
	if (!teamSeason) {
		throw new Error(`No team season found for team ${tid}`);
	}

	teamSeason.cash -= amount;
	await idb.cache.teamSeasons.put(teamSeason);

	await logEvent({
		type: "discipline",
		text: `The ${teamLink(tid)} were fined ${helpers.formatCurrency(amount / 1000, "M")}: ${escapeHtml(reason)}`,
		tids: [tid],
		showNotification: g.get("userTids").includes(tid),
		score: 20,
	});
};
