import {
	FIRST_APRON_TRADE_SALARY_MATCH,
	SECOND_APRON_TRADE_SALARY_MATCH,
} from "../../../common/nbaRules.ts";

// Small tolerance because salaries here are sums of floating point numbers
const EPSILON = 1e-6;

type ApronViolation =
	| {
			type: "secondApronMatch";
			ratio: number;
	  }
	| {
			type: "secondApronAggregation";
			// Largest single outgoing salary
			largest: number;
	  }
	| {
			type: "firstApronMatch";
			ratio: number;
	  };

// All salaries must be in the same units, like millions of dollars
export const getApronViolation = ({
	payrollAfter,
	incoming,
	outgoingSalaries,
	firstApron,
	secondApron,
}: {
	payrollAfter: number;
	incoming: number;
	outgoingSalaries: number[];
	firstApron: number | undefined;
	secondApron: number | undefined;
}): ApronViolation | undefined => {
	const outgoing = outgoingSalaries.reduce((sum, salary) => sum + salary, 0);
	const ratio =
		outgoing > 0 ? Math.floor((100 * incoming) / outgoing) : Infinity;

	const overSecondApron =
		secondApron !== undefined && payrollAfter > secondApron;
	if (overSecondApron) {
		if (
			incoming >
			(outgoing * SECOND_APRON_TRADE_SALARY_MATCH) / 100 + EPSILON
		) {
			return { type: "secondApronMatch", ratio };
		}

		// Can't combine several outgoing salaries to take back more than the biggest one of them
		const largest = Math.max(0, ...outgoingSalaries);
		if (incoming > largest + EPSILON) {
			return { type: "secondApronAggregation", largest };
		}

		return undefined;
	}

	const overFirstApron = firstApron !== undefined && payrollAfter > firstApron;
	if (
		overFirstApron &&
		incoming > (outgoing * FIRST_APRON_TRADE_SALARY_MATCH) / 100 + EPSILON
	) {
		return { type: "firstApronMatch", ratio };
	}

	return undefined;
};

// A team can't trade away a first round pick if that leaves it without a first round pick in two consecutive future drafts. Only seasons where first round picks have been generated are considered, because we don't know what will happen in seasons beyond that.
// Returns the first pair of consecutive seasons that would be left without a pick, or undefined if there is no problem.
export const getStepienViolation = ({
	allFirstRoundSeasons,
	ownedFirstRoundSeasonsAfter,
	sentFirstRoundSeasons,
}: {
	// Seasons where first round picks exist
	allFirstRoundSeasons: Set<number>;
	// Seasons where this team owns at least one first round pick after the trade
	ownedFirstRoundSeasonsAfter: Set<number>;
	// Seasons of first round picks this team is trading away
	sentFirstRoundSeasons: number[];
}): [number, number] | undefined => {
	const hasPick = (season: number) => ownedFirstRoundSeasonsAfter.has(season);

	for (const season of [...sentFirstRoundSeasons].sort((a, b) => a - b)) {
		for (const pair of [
			[season - 1, season],
			[season, season + 1],
		] as const) {
			if (
				allFirstRoundSeasons.has(pair[0]) &&
				allFirstRoundSeasons.has(pair[1]) &&
				!hasPick(pair[0]) &&
				!hasPick(pair[1])
			) {
				return [pair[0], pair[1]];
			}
		}
	}

	return undefined;
};

// Ratio of incoming to outgoing salary, as a percentage. It's Infinity when no salary is sent out.
export const describeSalaryRatio = (ratio: number) => {
	return Number.isFinite(ratio)
		? `Currently, that value is ${ratio}%.`
		: "Currently, it sends no salary.";
};
