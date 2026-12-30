import type { GameAttributesLeague } from "./types.ts";
import { nbaRulesActive } from "./nbaRules.ts";

// NBA two-way contract rules
export const TWO_WAY_SALARY_PERCENT = 50; // Of the minimum contract
export const TWO_WAY_MAX_GAMES = 50;
export const TWO_WAY_MAX_GAMES_SHORT_ROSTER = 90; // Combined, for a team with fewer than a full standard roster
export const TWO_WAY_FULL_STANDARD_ROSTER = 15;
export const TWO_WAY_MAX_YEARS_OF_SERVICE = 4;
export const TWO_WAY_MAX_CONTRACT_LENGTH = 2;

export const twoWayActive = (
	settings: Pick<
		GameAttributesLeague,
		"maxTwoWayPlayers" | "nbaStyleRules" | "salaryCapType"
	>,
) => {
	return nbaRulesActive(settings) && settings.maxTwoWayPlayers > 0;
};

// Thousands of dollars
export const getTwoWaySalary = (minContract: number) => {
	return Math.round((minContract * TWO_WAY_SALARY_PERCENT) / 100);
};

// Seasons a player has actually played in. Only counts regular season stats on a team.
export const getYearsOfService = (
	stats: { season: number; gp: number; playoffs: boolean; tid: number }[],
) => {
	const seasons = new Set<number>();
	for (const row of stats) {
		if (!row.playoffs && row.gp > 0 && row.tid >= 0) {
			seasons.add(row.season);
		}
	}
	return seasons.size;
};

// Only players in their fourth NBA season or earlier. A contract that would run into a fifth season isn't allowed either.
export const isEligibleForTwoWay = ({
	yearsOfServiceBefore,
	contractLength,
}: {
	// Seasons played before the first season of the contract
	yearsOfServiceBefore: number;
	contractLength: number;
}) => {
	return (
		contractLength >= 1 &&
		contractLength <= TWO_WAY_MAX_CONTRACT_LENGTH &&
		yearsOfServiceBefore + contractLength <= TWO_WAY_MAX_YEARS_OF_SERVICE
	);
};

// Two-way players can only be active for 50 games, or 90 for all of a team's two-way players combined if it doesn't have a full standard roster. They can't play in the playoffs.
export const isTwoWayAvailable = ({
	gp,
	teamTwoWayGp,
	numStandard,
	playoffs,
}: {
	gp: number;
	teamTwoWayGp: number;
	numStandard: number;
	playoffs: boolean;
}) => {
	if (playoffs) {
		return false;
	}

	if (gp >= TWO_WAY_MAX_GAMES) {
		return false;
	}

	if (
		numStandard < TWO_WAY_FULL_STANDARD_ROSTER &&
		teamTwoWayGp >= TWO_WAY_MAX_GAMES_SHORT_ROSTER
	) {
		return false;
	}

	return true;
};
