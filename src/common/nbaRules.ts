import type { GameAttributesLeague } from "./types.ts";

// Ratios of each payroll line to the salary cap, from the NBA
export const NBA_LUXURY_RATIO = 1.215;
export const NBA_FIRST_APRON_RATIO = 1.267;
export const NBA_SECOND_APRON_RATIO = 1.344;

// Max incoming salary, as a percentage of outgoing salary, for a team that ends a trade above each apron
export const FIRST_APRON_TRADE_SALARY_MATCH = 110;
export const SECOND_APRON_TRADE_SALARY_MATCH = 100;

// Needed so that picks 7 years out exist, which is what the NBA rules need to make sense
export const NBA_RULES_NUM_SEASONS_FUTURE_DRAFT_PICKS = 7;

type PayrollLineSettings = Pick<
	GameAttributesLeague,
	| "firstApronOverride"
	| "luxuryPayroll"
	| "luxuryPayrollOverride"
	| "nbaStyleRules"
	| "salaryCap"
	| "salaryCapType"
	| "secondApronOverride"
>;

// Aprons are only relevant in a soft cap league. Hard cap has no luxury tax, and no cap has no apron to be above.
export const nbaRulesActive = ({
	nbaStyleRules,
	salaryCapType,
}: Pick<GameAttributesLeague, "nbaStyleRules" | "salaryCapType">) => {
	return nbaStyleRules && salaryCapType === "soft";
};

const roundLine = (amount: number) => Math.round(amount / 10) * 10;

// All values are in thousands of dollars. Overrides of 0 mean "derive from the salary cap".
export const getPayrollLines = (
	settings: PayrollLineSettings,
): {
	luxuryPayroll: number;
	firstApron: number | undefined;
	secondApron: number | undefined;
} => {
	if (!nbaRulesActive(settings)) {
		return {
			luxuryPayroll: settings.luxuryPayroll,
			firstApron: undefined,
			secondApron: undefined,
		};
	}

	const { salaryCap } = settings;
	return {
		luxuryPayroll:
			settings.luxuryPayrollOverride > 0
				? settings.luxuryPayrollOverride
				: roundLine(salaryCap * NBA_LUXURY_RATIO),
		firstApron:
			settings.firstApronOverride > 0
				? settings.firstApronOverride
				: roundLine(salaryCap * NBA_FIRST_APRON_RATIO),
		secondApron:
			settings.secondApronOverride > 0
				? settings.secondApronOverride
				: roundLine(salaryCap * NBA_SECOND_APRON_RATIO),
	};
};
