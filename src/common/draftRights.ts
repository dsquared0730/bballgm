import type { GameAttributesLeague, PlayerWithoutKey } from "./types.ts";
import { nbaRulesActive } from "./nbaRules.ts";

// A player who was drafted by a team that has not signed him. The team holds his rights, and they can be traded. Only used with NBA-style rules and a soft cap.
export const draftRightsActive = (
	settings: Pick<GameAttributesLeague, "nbaStyleRules" | "salaryCapType">,
) => {
	return nbaRulesActive(settings);
};

// Share of drafted players from outside the league that are still under contract abroad, for each range of draft position. Top prospects almost never are.
export const INTL_CONTRACT_PROBABILITY = [
	{ maxRank: 10, probability: 0.02 },
	{ maxRank: 30, probability: 0.1 },
	{ maxRank: Infinity, probability: 0.25 },
];

// Years a foreign contract can still have left when a player is drafted, at most
export const INTL_CONTRACT_MAX_YEARS = 3;

type RightsPlayer = Pick<PlayerWithoutKey, "draft" | "intlContract" | "rights">;

// Last season rights are held through. They are checked at the start of each draft lottery phase, so a player drafted in 2026 with no foreign contract is lost when 2027 begins (one year), and a player under a foreign contract through 2028 is lost when 2029 begins (the year after that contract ends).
export const getRightsLapseSeason = (p: RightsPlayer) => {
	if (p.intlContract) {
		return p.intlContract.through + 1;
	}

	return (p.rights?.year ?? p.draft.year) + 1;
};

// Whether a foreign contract is still keeping this player from signing. A contract through season X ends after season X, so he is free to sign once that season's playoffs are over.
export const isStillUnderIntlContract = (
	p: Pick<PlayerWithoutKey, "intlContract">,
	season: number,
	phaseAfterPlayoffs: boolean,
) => {
	if (!p.intlContract) {
		return false;
	}

	if (p.intlContract.through > season) {
		return true;
	}

	return p.intlContract.through === season && !phaseAfterPlayoffs;
};

// First-round picks that are still unsigned and not under a foreign contract take up cap space, like in the NBA. Second-round picks and international players do not.
export const countsAsCapHold = (
	p: Pick<PlayerWithoutKey, "draft" | "intlContract">,
	season: number,
	phaseAfterPlayoffs: boolean,
) => {
	return (
		p.draft.round === 1 &&
		!isStillUnderIntlContract(p, season, phaseAfterPlayoffs)
	);
};

// Decide whether a player who was not already flagged is still under a foreign contract when drafted. Only players from outside the USA, and rarely top picks.
export const rollIntlContract = ({
	country,
	overallPick,
	season,
	random,
	randomYears,
}: {
	country: string;
	overallPick: number;
	season: number;
	random: () => number;
	randomYears: (min: number, max: number) => number;
}): { through: number } | undefined => {
	if (country === "USA" || country === "None") {
		return undefined;
	}

	const row = INTL_CONTRACT_PROBABILITY.find(
		(row2) => overallPick <= row2.maxRank,
	);
	if (!row || random() >= row.probability) {
		return undefined;
	}

	return {
		through: season + randomYears(1, INTL_CONTRACT_MAX_YEARS),
	};
};
